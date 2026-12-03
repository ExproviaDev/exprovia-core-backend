import { Hono } from 'hono';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../config/db';
import { siteSections, sites } from '../../db/schema';
import { AppError, notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { requireRole } from '../../middlewares/rbac';
import { idParam } from '../../validators/common.validator';
import { megaMenuSchema, updateSectionSchema, upsertSectionSchema } from '../../validators/content.validator';
import { Revalidation } from '../../services/revalidation.service';
import type { AppEnv } from '../../types';

const siteParam = z.object({ siteId: z.string().uuid() });
// NAVIGATION বদলালে সব page-এর header বদলায় → "*" = পুরো site revalidate
const pathsFor = (type: string) => (type === 'NAVIGATION' ? ['*'] : ['/']);

const r = new Hono<AppEnv>();
r.use('*', requireRole('CONTENT_WRITER'));

// GET /admin/sections/sites — the site picker for the sections page.
// /admin/sites is SUPER_ADMIN only (keys, origins), so a writer gets only id, name and slug here.
r.get('/sites', async (c) => {
  const rows = await db
    .select({ id: sites.id, name: sites.name, slug: sites.slug, isActive: sites.isActive })
    .from(sites)
    .orderBy(asc(sites.name));
  return c.json({ success: true, data: rows });
});

// GET /admin/sections/site/:siteId
r.get('/site/:siteId', validate('param', siteParam), async (c) => {
  const rows = await db
    .select()
    .from(siteSections)
    .where(eq(siteSections.siteId, c.req.valid('param').siteId))
    .orderBy(asc(siteSections.sectionType), asc(siteSections.displayOrder));
  return c.json({ success: true, data: rows });
});

// PUT /admin/sections/site/:siteId  — (sectionType + sectionKey) থাকলে update, না থাকলে create
r.put('/site/:siteId', validate('param', siteParam), validate('json', upsertSectionSchema), async (c) => {
  const { siteId } = c.req.valid('param');
  const body = c.req.valid('json');
  const [site] = await db.select({ id: sites.id }).from(sites).where(eq(sites.id, siteId));
  if (!site) throw notFound('Site');
  const [row] = await db
    .insert(siteSections)
    .values({ siteId, ...body })
    .onConflictDoUpdate({
      target: [siteSections.siteId, siteSections.sectionType, siteSections.sectionKey],
      set: {
        content: body.content,
        displayOrder: body.displayOrder,
        isActive: body.isActive,
        updatedAt: new Date(),
      },
    })
    .returning();
  Revalidation.dispatch({ siteIds: [siteId], paths: pathsFor(body.sectionType) }, 'section.upsert');
  return c.json({ success: true, data: row });
});

r.patch('/:id', validate('param', idParam), validate('json', updateSectionSchema), async (c) => {
  const { id } = c.req.valid('param');
  const body = c.req.valid('json');
  const [current] = await db
    .select({ sectionType: siteSections.sectionType, sectionKey: siteSections.sectionKey })
    .from(siteSections)
    .where(eq(siteSections.id, id));
  if (!current) throw notFound('Section');
  // type/key row-এ থাকে, তাই megaMenu-র shape এখানে দেখি — নাহলে PATCH দিয়ে ভুল menu ঢুকে যেত
  if (
    body.content !== undefined &&
    current.sectionType === 'NAVIGATION' &&
    current.sectionKey === 'megaMenu'
  ) {
    const res = megaMenuSchema.safeParse(body.content);
    if (!res.success) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Invalid request data',
        res.error.issues.map((i) => ({
          path: ['content', ...i.path.map(String)].join('.'),
          message: i.message,
        })),
      );
    }
  }
  const [row] = await db
    .update(siteSections)
    .set({ ...body, updatedAt: new Date() })
    .where(eq(siteSections.id, id))
    .returning();
  if (!row) throw notFound('Section');
  Revalidation.dispatch({ siteIds: [row.siteId], paths: pathsFor(row.sectionType) }, 'section.update');
  return c.json({ success: true, data: row });
});

r.delete('/:id', validate('param', idParam), async (c) => {
  const [row] = await db
    .delete(siteSections)
    .where(eq(siteSections.id, c.req.valid('param').id))
    .returning();
  if (!row) throw notFound('Section');
  Revalidation.dispatch({ siteIds: [row.siteId], paths: pathsFor(row.sectionType) }, 'section.delete');
  return c.json({ success: true, data: { deleted: true } });
});

export default r;
