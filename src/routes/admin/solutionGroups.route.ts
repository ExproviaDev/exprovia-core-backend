import { Hono } from 'hono';
import { asc, count, eq, getTableColumns, max, sql } from 'drizzle-orm';
import { db } from '../../config/db';
import { contentSiteMappings, solutionGroups, solutions } from '../../db/schema';
import { AppError, badRequest, notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { requireRole } from '../../middlewares/rbac';
import { idParam } from '../../validators/common.validator';
import { reorderIdsSchema, siteIdsSchema } from '../../validators/service.validator';
import { createGroupSchema, updateGroupSchema } from '../../validators/solution.validator';
import { Revalidation } from '../../services/revalidation.service';
import { deleteMappings, unfeature } from '../../services/entity.service';
import { mappedSiteIds, setSites } from '../../services/siteAccess.service';
import { uniqueOr409 } from '../../services/solutionAdmin.service';
import type { AppEnv } from '../../types';

// The main solutions: a mega menu column and a /solutions section. A website shows one when it is
// published and mapped there (siteIds; Mappings → Solution groups). Order is per website (Mappings).
const r = new Hono<AppEnv>();
r.use('*', requireRole('CONTENT_WRITER'));

const SLUG_TAKEN = 'This id or anchor is already used by another group. Pick another one.';

async function refresh(id: string, reason: string) {
  Revalidation.dispatch(await Revalidation.collectSolutionGroup(id), reason);
}

// LIST: all, in order, with how many solutions each has and its websites (a few rows, no paging)
r.get('/', async (c) => {
  const rows = await db
    .select({
      ...getTableColumns(solutionGroups),
      solutionCount: count(solutions.id),
      siteIds: mappedSiteIds('SOLUTION_GROUP', solutionGroups.id),
    })
    .from(solutionGroups)
    .leftJoin(solutions, eq(solutions.groupId, solutionGroups.id))
    .groupBy(solutionGroups.id)
    .orderBy(asc(solutionGroups.position), asc(solutionGroups.label));
  return c.json({ success: true, data: rows });
});

r.get('/:id', validate('param', idParam), async (c) => {
  const [row] = await db
    .select({
      ...getTableColumns(solutionGroups),
      siteIds: mappedSiteIds('SOLUTION_GROUP', solutionGroups.id),
    })
    .from(solutionGroups)
    .where(eq(solutionGroups.id, c.req.valid('param').id));
  if (!row) throw notFound('Group');
  return c.json({ success: true, data: row });
});

// CREATE: a draft at the end of the list, on no website yet, so nothing to revalidate
r.post('/', validate('json', createGroupSchema), async (c) => {
  const body = c.req.valid('json');
  const [last] = await db.select({ v: max(solutionGroups.position) }).from(solutionGroups);
  const [row] = await uniqueOr409(SLUG_TAKEN, () =>
    db
      .insert(solutionGroups)
      .values({ ...body, position: (last?.v ?? -1) + 1, status: 'draft' })
      .returning(),
  );
  return c.json({ success: true, data: row }, 201);
});

r.patch('/:id', validate('param', idParam), validate('json', updateGroupSchema), async (c) => {
  const { id } = c.req.valid('param');
  const [row] = await uniqueOr409(SLUG_TAKEN, () =>
    db.update(solutionGroups).set(c.req.valid('json')).where(eq(solutionGroups.id, id)).returning(),
  );
  if (!row) throw notFound('Group');
  await refresh(id, 'solution-group.update');
  return c.json({ success: true, data: row });
});

// PUT /admin/solution-groups/reorder { ids } — every group, in the new order. Also the order on every website.
r.put('/reorder', validate('json', reorderIdsSchema), async (c) => {
  const { ids } = c.req.valid('json');
  const all = await db.select({ id: solutionGroups.id }).from(solutionGroups);
  const known = new Set(all.map((a) => a.id));
  if (ids.length !== all.length || ids.some((id) => !known.has(id)))
    throw badRequest('Send every group id exactly once — nothing was changed');
  const values = sql.join(
    ids.map((id, i) => sql`(${id}::uuid, ${i}::int)`),
    sql`, `,
  );
  await db.transaction(async (tx) => {
    await tx.execute(sql`
      UPDATE ${solutionGroups} SET position = v.ord, updated_at = now()
      FROM (VALUES ${values}) AS v(id, ord)
      WHERE ${solutionGroups.id} = v.id`);
    await tx.execute(sql`
      UPDATE ${contentSiteMappings} SET display_order = v.ord + 1
      FROM (VALUES ${values}) AS v(id, ord)
      WHERE ${contentSiteMappings.entityType} = 'SOLUTION_GROUP' AND ${contentSiteMappings.entityId} = v.id`);
  });
  const targets = await Promise.all(ids.map((id) => Revalidation.collectSolutionGroup(id)));
  Revalidation.dispatch(Revalidation.merge(...targets), 'solution-group.reorder');
  return c.json({ success: true, data: { reordered: ids.length } });
});

// PUT /admin/solution-groups/:id/solutions/reorder { ids } — the order of its pages (menu items, tiles)
r.put('/:id/solutions/reorder', validate('param', idParam), validate('json', reorderIdsSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { ids } = c.req.valid('json');
  const mine = await db.select({ id: solutions.id }).from(solutions).where(eq(solutions.groupId, id));
  const known = new Set(mine.map((s) => s.id));
  if (ids.length !== mine.length || ids.some((sid) => !known.has(sid)))
    throw badRequest('Send every solution id of this group exactly once — nothing was changed');
  const values = sql.join(
    ids.map((sid, i) => sql`(${sid}::uuid, ${i}::int)`),
    sql`, `,
  );
  await db.execute(sql`
    UPDATE ${solutions} SET group_position = v.ord, updated_at = now()
    FROM (VALUES ${values}) AS v(id, ord)
    WHERE ${solutions.id} = v.id AND ${solutions.groupId} = ${id}`);
  await refresh(id, 'solution-group.solutions-reorder');
  return c.json({ success: true, data: { reordered: ids.length } });
});

async function setStatus(id: string, status: 'draft' | 'published', reason: string) {
  const row = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(solutionGroups)
      .set({ status })
      .where(eq(solutionGroups.id, id))
      .returning();
    // offline: it gives up its Featured and home page places on every website
    if (updated && status !== 'published') await unfeature(tx, 'SOLUTION_GROUP', id);
    return updated;
  });
  if (!row) throw notFound('Group');
  await refresh(id, reason);
  return row;
}
r.post('/:id/publish', validate('param', idParam), async (c) => {
  const row = await setStatus(c.req.valid('param').id, 'published', 'solution-group.publish');
  return c.json({ success: true, data: row });
});
r.post('/:id/unpublish', validate('param', idParam), async (c) => {
  const row = await setStatus(c.req.valid('param').id, 'draft', 'solution-group.unpublish');
  return c.json({ success: true, data: row });
});

r.get('/:id/sites', validate('param', idParam), async (c) => {
  const [row] = await db
    .select({ siteIds: mappedSiteIds('SOLUTION_GROUP', solutionGroups.id) })
    .from(solutionGroups)
    .where(eq(solutionGroups.id, c.req.valid('param').id));
  if (!row) throw notFound('Group');
  return c.json({ success: true, data: row });
});

// PUT /admin/solution-groups/:id/sites { siteIds } — the websites whose menu and /solutions show it.
// Its solutions keep their own mappings (their pages still open by link).
r.put('/:id/sites', validate('param', idParam), validate('json', siteIdsSchema), async (c) => {
  const { id } = c.req.valid('param');
  const [g] = await db
    .select({ id: solutionGroups.id })
    .from(solutionGroups)
    .where(eq(solutionGroups.id, id));
  if (!g) throw notFound('Group');
  const { before, after } = await setSites('SOLUTION_GROUP', id, c.req.valid('json').siteIds);
  Revalidation.dispatch(
    Revalidation.merge(await Revalidation.collectSolutionGroup(id), { siteIds: before, tags: [] }),
    'solution-group.sites',
  );
  return c.json({ success: true, data: { siteIds: after } });
});

// DELETE: only an empty group (move or delete its solutions first). Its mappings go too.
r.delete('/:id', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const [used] = await db.select({ n: count() }).from(solutions).where(eq(solutions.groupId, id));
  const n = used?.n ?? 0;
  if (n > 0)
    throw new AppError(
      409,
      'GROUP_IN_USE',
      `This group has ${n} solution${n === 1 ? '' : 's'}. Move them to another group or delete them first.`,
    );
  const target = await Revalidation.collectSolutionGroup(id);
  const row = await db.transaction(async (tx) => {
    const [deleted] = await tx
      .delete(solutionGroups)
      .where(eq(solutionGroups.id, id))
      .returning({ id: solutionGroups.id });
    if (deleted) await deleteMappings(tx, 'SOLUTION_GROUP', [id]);
    return deleted;
  });
  if (!row) throw notFound('Group');
  Revalidation.dispatch(target, 'solution-group.delete');
  return c.json({ success: true, data: { deleted: true } });
});

export default r;
