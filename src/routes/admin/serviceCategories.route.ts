import { Hono } from 'hono';
import { asc, count, eq, getTableColumns, max, sql } from 'drizzle-orm';
import { db } from '../../config/db';
import {
  contentSiteMappings,
  serviceCategories,
  serviceCategoryBenefits,
  serviceCategoryFit,
  serviceCategoryIntro,
  serviceCategorySteps,
  services,
} from '../../db/schema';
import { AppError, badRequest, notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { requireRole } from '../../middlewares/rbac';
import { idParam } from '../../validators/common.validator';
import {
  categoryOverviewSchema,
  createCategorySchema,
  reorderIdsSchema,
  siteIdsSchema,
  updateCategorySchema,
} from '../../validators/service.validator';
import { Revalidation } from '../../services/revalidation.service';
import { loadOverview } from '../../services/categoryOverview.service';
import { deleteMappings, unfeature } from '../../services/entity.service';
import { mappedSiteIds, setSites } from '../../services/siteAccess.service';
import type { AppEnv } from '../../types';

// The main services. A website shows one when it is mapped there (siteIds; Mappings → Main services)
// and the website shows at least one of its services. Order and featured are per website (Mappings).
const r = new Hono<AppEnv>();
r.use('*', requireRole('CONTENT_WRITER'));

// LIST: all, in order, with how many services each has (a few rows, no paging)
r.get('/', async (c) => {
  const rows = await db
    .select({
      id: serviceCategories.id,
      slug: serviceCategories.slug,
      name: serviceCategories.name,
      tagline: serviceCategories.tagline,
      icon: serviceCategories.icon,
      color: serviceCategories.color,
      imageUrl: serviceCategories.imageUrl,
      overviewTitle: serviceCategories.overviewTitle, // null: its page shows no Overview
      position: serviceCategories.position,
      status: serviceCategories.status,
      updatedAt: serviceCategories.updatedAt,
      serviceCount: count(services.id),
      siteIds: mappedSiteIds('SERVICE_CATEGORY', serviceCategories.id),
    })
    .from(serviceCategories)
    .leftJoin(services, eq(services.categoryId, serviceCategories.id))
    .groupBy(serviceCategories.id)
    .orderBy(asc(serviceCategories.position), asc(serviceCategories.name));
  return c.json({ success: true, data: rows });
});

r.get('/:id', validate('param', idParam), async (c) => {
  const [row] = await db
    .select({
      ...getTableColumns(serviceCategories),
      siteIds: mappedSiteIds('SERVICE_CATEGORY', serviceCategories.id),
    })
    .from(serviceCategories)
    .where(eq(serviceCategories.id, c.req.valid('param').id));
  if (!row) throw notFound('Category');
  return c.json({ success: true, data: { ...row, overview: await loadOverview(row.id) } });
});

// PUT /admin/service-categories/:id/overview — the category page's Overview: title, accent and its four lists,
// all replaced in one transaction (the lists in the order sent). An empty one turns the Overview off.
r.put('/:id/overview', validate('param', idParam), validate('json', categoryOverviewSchema), async (c) => {
  const { id } = c.req.valid('param');
  const o = c.req.valid('json');
  await db.transaction(async (tx) => {
    const [row] = await tx
      .update(serviceCategories)
      .set({ overviewTitle: o.title, overviewAccent: o.accent })
      .where(eq(serviceCategories.id, id))
      .returning({ id: serviceCategories.id });
    if (!row) throw notFound('Category');
    const at = <T>(list: T[]) => list.map((x, position) => ({ ...x, categoryId: id, position }));
    await tx.delete(serviceCategoryIntro).where(eq(serviceCategoryIntro.categoryId, id));
    await tx.delete(serviceCategoryFit).where(eq(serviceCategoryFit.categoryId, id));
    await tx.delete(serviceCategoryBenefits).where(eq(serviceCategoryBenefits.categoryId, id));
    await tx.delete(serviceCategorySteps).where(eq(serviceCategorySteps.categoryId, id));
    if (o.intro.length) await tx.insert(serviceCategoryIntro).values(at(o.intro.map((text) => ({ text }))));
    if (o.fit.length) await tx.insert(serviceCategoryFit).values(at(o.fit.map((text) => ({ text }))));
    if (o.benefits.length) await tx.insert(serviceCategoryBenefits).values(at(o.benefits));
    if (o.steps.length) await tx.insert(serviceCategorySteps).values(at(o.steps));
  });
  Revalidation.dispatch(await Revalidation.collectCategory(id), 'category.overview');
  return c.json({ success: true, data: await loadOverview(id) });
});

// PUT /admin/service-categories/:id/sites { siteIds } — the websites that show it and its services ([] = none).
// A new website gets it at the end of its list, not featured. Its services keep their own mappings.
r.put('/:id/sites', validate('param', idParam), validate('json', siteIdsSchema), async (c) => {
  const { id } = c.req.valid('param');
  const [cat] = await db
    .select({ id: serviceCategories.id })
    .from(serviceCategories)
    .where(eq(serviceCategories.id, id));
  if (!cat) throw notFound('Category');
  // before and after: a site that loses the category must refresh too
  const before = await Revalidation.collectCategory(id);
  const { after } = await setSites('SERVICE_CATEGORY', id, c.req.valid('json').siteIds);
  Revalidation.dispatch(Revalidation.merge(before, await Revalidation.collectCategory(id)), 'category.sites');
  return c.json({ success: true, data: { siteIds: after } });
});

// CREATE: goes to the end of the list. No services yet, so nothing to revalidate.
r.post('/', validate('json', createCategorySchema), async (c) => {
  const body = c.req.valid('json');
  const [last] = await db.select({ v: max(serviceCategories.position) }).from(serviceCategories);
  const [row] = await db
    .insert(serviceCategories)
    .values({ ...body, position: (last?.v ?? -1) + 1 })
    .returning();
  return c.json({ success: true, data: row }, 201);
});

r.patch('/:id', validate('param', idParam), validate('json', updateCategorySchema), async (c) => {
  const { id } = c.req.valid('param');
  const row = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(serviceCategories)
      .set(c.req.valid('json'))
      .where(eq(serviceCategories.id, id))
      .returning();
    // offline: it gives up its Featured and home page places on every website
    if (updated && updated.status !== 'published') await unfeature(tx, 'SERVICE_CATEGORY', id);
    return updated;
  });
  if (!row) throw notFound('Category');
  Revalidation.dispatch(await Revalidation.collectCategory(id), 'category.update');
  return c.json({ success: true, data: row });
});

// PUT /admin/service-categories/reorder { ids: [...] } — every category, in the new order
r.put('/reorder', validate('json', reorderIdsSchema), async (c) => {
  const { ids } = c.req.valid('json');
  const all = await db.select({ id: serviceCategories.id }).from(serviceCategories);
  const known = new Set(all.map((a) => a.id));
  if (ids.length !== all.length || ids.some((id) => !known.has(id)))
    throw badRequest('Send every category id exactly once — nothing was changed');
  const values = sql.join(
    ids.map((id, i) => sql`(${id}::uuid, ${i}::int)`),
    sql`, `,
  );
  await db.execute(sql`
    UPDATE ${serviceCategories} SET position = v.ord, updated_at = now()
    FROM (VALUES ${values}) AS v(id, ord)
    WHERE ${serviceCategories.id} = v.id`);
  // the same order on every website (Mappings can change one website afterwards)
  await db.execute(sql`
    UPDATE ${contentSiteMappings} SET display_order = v.ord + 1
    FROM (VALUES ${values}) AS v(id, ord)
    WHERE ${contentSiteMappings.entityType} = 'SERVICE_CATEGORY' AND ${contentSiteMappings.entityId} = v.id`);
  const targets = await Promise.all(ids.map((id) => Revalidation.collectCategory(id)));
  Revalidation.dispatch(Revalidation.merge(...targets), 'category.reorder');
  return c.json({ success: true, data: { reordered: ids.length } });
});

// PUT /admin/service-categories/:id/services/reorder { ids: [...] } — the order of its service cards
r.put('/:id/services/reorder', validate('param', idParam), validate('json', reorderIdsSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { ids } = c.req.valid('json');
  const mine = await db.select({ id: services.id }).from(services).where(eq(services.categoryId, id));
  const known = new Set(mine.map((s) => s.id));
  if (ids.length !== mine.length || ids.some((sid) => !known.has(sid)))
    throw badRequest('Send every service id of this category exactly once — nothing was changed');
  const values = sql.join(
    ids.map((sid, i) => sql`(${sid}::uuid, ${i}::int)`),
    sql`, `,
  );
  await db.execute(sql`
    UPDATE ${services} SET category_position = v.ord, updated_at = now()
    FROM (VALUES ${values}) AS v(id, ord)
    WHERE ${services.id} = v.id AND ${services.categoryId} = ${id}`);
  Revalidation.dispatch(await Revalidation.collectCategory(id), 'category.services-reorder');
  return c.json({ success: true, data: { reordered: ids.length } });
});

// DELETE: only an empty category (move or delete its services first)
r.delete('/:id', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const [used] = await db.select({ n: count() }).from(services).where(eq(services.categoryId, id));
  if ((used?.n ?? 0) > 0)
    throw new AppError(409, 'CATEGORY_IN_USE', 'Move or delete the services of this category first');
  const row = await db.transaction(async (tx) => {
    const [deleted] = await tx
      .delete(serviceCategories)
      .where(eq(serviceCategories.id, id))
      .returning({ id: serviceCategories.id });
    if (deleted) await deleteMappings(tx, 'SERVICE_CATEGORY', [id]);
    return deleted;
  });
  if (!row) throw notFound('Category');
  return c.json({ success: true, data: { deleted: true } });
});

export default r;
