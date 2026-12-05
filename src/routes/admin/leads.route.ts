import { Hono } from 'hono';
import { and, asc, count, desc, eq, gte, ilike, inArray, lte, not, or, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import { db } from '../../config/db';
import { leads, sites } from '../../db/schema';
import { AppError, notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { likePattern, offsetOf, pageMeta } from '../../lib/pagination';
import { toCsv } from '../../lib/csv';
import { requireRole } from '../../middlewares/rbac';
import { idParam } from '../../validators/common.validator';
import { leadListQuery, leadSort, updateLeadSchema } from '../../validators/lead.validator';
import { LeadDispatcher } from '../../services/leadDispatcher.service';
import { canEmail, isSuppressed } from '../../services/suppression.service';
import type { AppEnv } from '../../types';

const r = new Hono<AppEnv>();

// the unsubscribe token is a secret of the lead's own link: the admin never needs it
const withoutToken = <T extends { unsubscribeToken: string }>({ unsubscribeToken: _t, ...rest }: T) => rest;
r.use('*', requireRole('LEAD_MANAGER'));

function filters(q: z.infer<typeof leadListQuery>) {
  const conds: SQL[] = [];
  if (q.siteId) conds.push(eq(leads.sourceSiteId, q.siteId));
  if (q.status) conds.push(eq(leads.status, q.status));
  if (q.canEmail === 'yes') conds.push(canEmail());
  if (q.canEmail === 'no') conds.push(not(canEmail()));
  if (q.syncStatus) conds.push(eq(leads.thirdPartySyncStatus, q.syncStatus));
  if (q.from) conds.push(gte(leads.createdAt, q.from));
  if (q.to) conds.push(lte(leads.createdAt, q.to));
  if (q.q) conds.push(or(ilike(leads.fullName, likePattern(q.q)), ilike(leads.email, likePattern(q.q)))!);
  return conds.length ? and(...conds) : undefined;
}

const listCols = {
  id: leads.id,
  siteId: leads.sourceSiteId,
  siteName: sites.name,
  fullName: leads.fullName,
  email: leads.email,
  phone: leads.phone,
  company: leads.company,
  serviceInterest: leads.serviceInterest,
  marketingConsent: leads.marketingConsent,
  // on the do-not-email list (unsubscribed, bounced, complained)
  unsubscribed: isSuppressed().mapWith(Boolean),
  status: leads.status,
  thirdPartySyncStatus: leads.thirdPartySyncStatus,
  sourcePageUrl: leads.sourcePageUrl,
  createdAt: leads.createdAt,
};

// GET /admin/leads?siteId=&status=NEW&syncStatus=&from=2026-12-01&to=&q=jane&sortBy=createdAt&sortOrder=desc&page=1
r.get('/', validate('query', leadListQuery), async (c) => {
  const q = c.req.valid('query');
  const where = filters(q);
  const [rows, totalRes] = await Promise.all([
    db
      .select(listCols)
      .from(leads)
      .innerJoin(sites, eq(sites.id, leads.sourceSiteId))
      .where(where)
      .orderBy(...leadSort.orderBy(q.sortBy, q.sortOrder, leads.id))
      .limit(q.limit)
      .offset(offsetOf(q.page, q.limit)),
    db.select({ total: count() }).from(leads).where(where),
  ]);
  return c.json({ success: true, data: rows, meta: pageMeta(q.page, q.limit, totalRes[0]?.total ?? 0) });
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

// GET /admin/leads/export.csv?… — the same filters, newest first, at most 10 000 rows.
// Must stay above /:id, or "export.csv" is read as an id (400).
r.get('/export.csv', validate('query', leadListQuery), async (c) => {
  const rows = await db
    .select({
      ...listCols,
      message: leads.message,
      utmSource: leads.utmSource,
      utmMedium: leads.utmMedium,
      utmCampaign: leads.utmCampaign,
    })
    .from(leads)
    .innerJoin(sites, eq(sites.id, leads.sourceSiteId))
    .where(filters(c.req.valid('query')))
    .orderBy(desc(leads.createdAt), desc(leads.id))
    .limit(10_000);
  const header = [
    'id',
    'site',
    'fullName',
    'email',
    'phone',
    'company',
    'serviceInterest',
    'marketingConsent',
    'unsubscribed',
    'status',
    'sync',
    'sourcePageUrl',
    'message',
    'utmSource',
    'utmMedium',
    'utmCampaign',
    'createdAt',
  ];
  const csv = toCsv(
    header,
    rows.map((l) => [
      l.id,
      l.siteName,
      l.fullName,
      l.email,
      l.phone,
      l.company,
      l.serviceInterest,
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
    ]),
  );
  return c.body(csv, 200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="leads-${new Date().toISOString().slice(0, 10)}.csv"`,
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
