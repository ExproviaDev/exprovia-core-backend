import { Hono } from 'hono';
import { z } from 'zod';
import { and, asc, count, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../../config/db';
import { contentSiteMappings, leadFormSettings, leads, serviceCategories, sites } from '../../db/schema';
import { AppError, badRequest, notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { keysetPage, keysOf } from '../../lib/keyset';
import { toCsv } from '../../lib/csv';
import { EXPORT_HEADER, toXlsx } from '../../lib/xlsx';
import { requireRole } from '../../middlewares/rbac';
import { idParam } from '../../validators/common.validator';
import {
  leadFormSettingsSchema,
  leadListQuery,
  leadSort,
  updateLeadSchema,
} from '../../validators/lead.validator';
import { LeadDispatcher } from '../../services/leadDispatcher.service';
import { isSuppressed } from '../../services/suppression.service';
import { leadFilters as filters } from '../../services/leadFilters';
import { Revalidation } from '../../services/revalidation.service';
import type { AppEnv } from '../../types';

const r = new Hono<AppEnv>();
const siteIdParam = z.object({ siteId: z.string().uuid() });

// the unsubscribe token is a secret of the lead's own link: the admin never needs it
const withoutToken = <T extends { unsubscribeToken: string }>({ unsubscribeToken: _t, ...rest }: T) => rest;
r.use('*', requireRole('LEAD_MANAGER'));

r.get('/form-options/:siteId', validate('param', siteIdParam), async (c) => {
  const { siteId } = c.req.valid('param');
  const [site] = await db.select({ id: sites.id }).from(sites).where(eq(sites.id, siteId));
  if (!site) throw notFound('Website');
  const [settings] = await db
    .select({
      budgetOptions: leadFormSettings.budgetOptions,
      projectTypes: leadFormSettings.projectTypes,
      emailRequired: leadFormSettings.emailRequired,
      serviceCategoryIds: leadFormSettings.serviceCategoryIds,
    })
    .from(leadFormSettings)
    .where(eq(leadFormSettings.siteId, siteId));
  const availableServices = await db
    .select({ id: serviceCategories.id, name: serviceCategories.name })
    .from(contentSiteMappings)
    .innerJoin(serviceCategories, eq(serviceCategories.id, contentSiteMappings.entityId))
    .where(
      and(
        eq(contentSiteMappings.siteId, siteId),
        eq(contentSiteMappings.entityType, 'SERVICE_CATEGORY'),
        eq(serviceCategories.status, 'published'),
      ),
    )
    .orderBy(
      asc(contentSiteMappings.displayOrder),
      asc(serviceCategories.position),
      asc(serviceCategories.name),
    );
  return c.json({
    success: true,
    data: {
      siteId,
      budgetOptions: settings?.budgetOptions ?? [],
      projectTypes: settings?.projectTypes ?? [],
      emailRequired: settings?.emailRequired ?? true,
      serviceCategoryIds: (settings?.serviceCategoryIds ?? []).filter((id) =>
        availableServices.some((service) => service.id === id),
      ),
      availableServices,
    },
  });
});

r.put(
  '/form-options/:siteId',
  validate('param', siteIdParam),
  validate('json', leadFormSettingsSchema),
  async (c) => {
    const { siteId } = c.req.valid('param');
    const [site] = await db.select({ id: sites.id }).from(sites).where(eq(sites.id, siteId));
    if (!site) throw notFound('Website');
    const values = c.req.valid('json');
    const availableServices = await db
      .select({ id: serviceCategories.id })
      .from(contentSiteMappings)
      .innerJoin(serviceCategories, eq(serviceCategories.id, contentSiteMappings.entityId))
      .where(
        and(
          eq(contentSiteMappings.siteId, siteId),
          eq(contentSiteMappings.entityType, 'SERVICE_CATEGORY'),
          eq(serviceCategories.status, 'published'),
        ),
      );
    const availableIds = new Set(availableServices.map((service) => service.id));
    if (values.serviceCategoryIds.some((id) => !availableIds.has(id)))
      throw badRequest('Choose only published main services mapped to this website');
    const [settings] = await db
      .insert(leadFormSettings)
      .values({ siteId, ...values })
      .onConflictDoUpdate({
        target: leadFormSettings.siteId,
        set: { ...values, updatedAt: new Date() },
      })
      .returning();
    Revalidation.dispatch({ siteIds: [siteId], tags: ['lead-form-options'] }, 'lead-form-options.update');
    return c.json({ success: true, data: settings });
  },
);

const listCols = {
  id: leads.id,
  siteId: leads.sourceSiteId,
  siteName: sites.name,
  fullName: leads.fullName,
  email: leads.email,
  phone: leads.phone,
  company: leads.company,
  serviceInterest: leads.serviceInterest,
  goal: leads.goal,
  budget: leads.budget,
  projectType: leads.projectType,
  marketingConsent: leads.marketingConsent,
  // on the do-not-email list (unsubscribed, bounced, complained)
  unsubscribed: isSuppressed().mapWith(Boolean),
  status: leads.status,
  thirdPartySyncStatus: leads.thirdPartySyncStatus,
  sourcePageUrl: leads.sourcePageUrl,
  createdAt: leads.createdAt,
};

// GET /admin/leads?siteId=&status=NEW&syncStatus=&from=2026-12-01&to=&q=jane&sortBy=createdAt&sortOrder=desc&cursor=
r.get('/', validate('query', leadListQuery), async (c) => {
  const q = c.req.valid('query');
  const where = filters(q);
  const spec = leadSort.spec('leads', q.sortBy, q.sortOrder, leads.id);
  const [page, totalRes] = await Promise.all([
    keysetPage(spec, q, (p) =>
      db
        .select({ ...listCols, __key: keysOf(spec) })
        .from(leads)
        .innerJoin(sites, eq(sites.id, leads.sourceSiteId))
        .where(and(where, p.where))
        .orderBy(...p.orderBy)
        .limit(p.limit),
    ),
    db.select({ total: count() }).from(leads).where(where),
  ]);
  return c.json({
    success: true,
    data: page.data,
    meta: { limit: q.limit, total: totalRes[0]?.total ?? 0, ...page.cursors },
  });
});

// GET /admin/leads/sites — the site filter on the leads page.
// /admin/sites is SUPER_ADMIN only (keys, origins), so a lead manager gets only id and name here.
// Must stay above /:id, or "sites" is read as an id (400).
r.get('/sites', async (c) => {
  const rows = await db
    .select({ id: sites.id, name: sites.name, isActive: sites.isActive })
    .from(sites)
    .orderBy(asc(sites.name));
  return c.json({ success: true, data: rows });
});

/** The rows of an export: the same filters as the list, newest first, at most 10 000 */
async function exportRows(q: z.infer<typeof leadListQuery>) {
  const rows = await db
    .select({
      ...listCols,
      message: leads.message,
      goal: leads.goal,
      budget: leads.budget,
      utmSource: leads.utmSource,
      utmMedium: leads.utmMedium,
      utmCampaign: leads.utmCampaign,
    })
    .from(leads)
    .innerJoin(sites, eq(sites.id, leads.sourceSiteId))
    .where(filters(q))
    .orderBy(desc(leads.createdAt), desc(leads.id))
    .limit(10_000);
  return rows.map((l) => [
    l.id,
    l.siteName,
    l.fullName,
    l.email,
    l.phone,
    l.company,
    l.serviceInterest,
    l.goal,
    l.budget,
    l.projectType,
    l.marketingConsent ? 'yes' : 'no',
    l.unsubscribed ? 'yes' : 'no',
    l.status,
    l.thirdPartySyncStatus,
    l.sourcePageUrl,
    l.message,
    l.utmSource,
    l.utmMedium,
    l.utmCampaign,
    l.createdAt,
  ]);
}

const exportName = (ext: string) =>
  `attachment; filename="leads-${new Date().toISOString().slice(0, 10)}.${ext}"`;

// GET /admin/leads/export.csv?… — the same filters as the list.
// Must stay above /:id, or "export.csv" is read as an id (400).
r.get('/export.csv', validate('query', leadListQuery), async (c) => {
  const csv = toCsv(EXPORT_HEADER, await exportRows(c.req.valid('query')));
  return c.body(csv, 200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': exportName('csv'),
  });
});

// GET /admin/leads/export.xlsx?… — the same rows as a real Excel file (opens in Excel and Google Sheets)
r.get('/export.xlsx', validate('query', leadListQuery), async (c) => {
  const file = await toXlsx('Leads', EXPORT_HEADER, await exportRows(c.req.valid('query')));
  return c.body(file, 200, {
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': exportName('xlsx'),
  });
});

r.get('/:id', validate('param', idParam), async (c) => {
  const [row] = await db
    .select({ lead: leads, siteName: sites.name, unsubscribed: isSuppressed().mapWith(Boolean) })
    .from(leads)
    .innerJoin(sites, eq(sites.id, leads.sourceSiteId))
    .where(eq(leads.id, c.req.valid('param').id));
  if (!row) throw notFound('Lead');
  return c.json({
    success: true,
    data: { ...withoutToken(row.lead), siteName: row.siteName, unsubscribed: row.unsubscribed },
  });
});

// PATCH /admin/leads/:id — { status: NEW | PROCESSED | ARCHIVED }
r.patch('/:id', validate('param', idParam), validate('json', updateLeadSchema), async (c) => {
  const [row] = await db
    .update(leads)
    .set(c.req.valid('json'))
    .where(eq(leads.id, c.req.valid('param').id))
    .returning();
  if (!row) throw notFound('Lead');
  return c.json({ success: true, data: withoutToken(row) });
});

// POST /admin/leads/:id/retry-sync — send a FAILED / SKIPPED (or stuck PENDING) lead to the CRM again.
// An already SYNCED lead → 409, so the CRM never gets it twice.
r.post('/:id/retry-sync', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const [row] = await db
    .update(leads)
    .set({ thirdPartySyncStatus: 'PENDING' })
    .where(and(eq(leads.id, id), inArray(leads.thirdPartySyncStatus, ['FAILED', 'SKIPPED', 'PENDING'])))
    .returning({ id: leads.id });
  if (!row) {
    const [exists] = await db.select({ id: leads.id }).from(leads).where(eq(leads.id, id));
    if (!exists) throw notFound('Lead');
    throw new AppError(409, 'ALREADY_SYNCED', 'This lead is already in the CRM');
  }
  LeadDispatcher.dispatch(id);
  return c.json({ success: true, data: { queued: true } }, 202);
});

export default r;
