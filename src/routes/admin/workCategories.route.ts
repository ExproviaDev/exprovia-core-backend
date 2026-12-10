import { Hono } from 'hono';
import { z } from 'zod';
import { asc, count, eq, getTableColumns, sql } from 'drizzle-orm';
import { db } from '../../config/db';
import { workCategories, workItemCategories } from '../../db/schema';
import { AppError, notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { requireRole } from '../../middlewares/rbac';
import { Revalidation } from '../../services/revalidation.service';
import { idParam } from '../../validators/common.validator';
import { updateWorkCategorySchema, workCategorySchema } from '../../validators/work.validator';
import type { AppEnv } from '../../types';

const r = new Hono<AppEnv>();
r.use('*', requireRole('CONTENT_WRITER'));

const createSchema = workCategorySchema;
const updateSchema = updateWorkCategorySchema;

r.get('/', async (c) => {
  const data = await db
    .select({ ...getTableColumns(workCategories), workCount: count(workItemCategories.workId) })
    .from(workCategories)
    .leftJoin(workItemCategories, eq(workItemCategories.categoryId, workCategories.id))
    .groupBy(workCategories.id)
    .orderBy(asc(workCategories.position), asc(workCategories.name));
  return c.json({ success: true, data });
});

r.get('/:id', validate('param', idParam), async (c) => {
  const [row] = await db
    .select()
    .from(workCategories)
    .where(eq(workCategories.id, c.req.valid('param').id));
  if (!row) throw notFound('Work category');
  return c.json({ success: true, data: row });
});

r.post('/', validate('json', createSchema), async (c) => {
  const [row] = await db.insert(workCategories).values(c.req.valid('json')).returning();
  return c.json({ success: true, data: row }, 201);
});

r.patch('/:id', validate('param', idParam), validate('json', updateSchema), async (c) => {
  const { id } = c.req.valid('param');
  const before = await Revalidation.collectWorkCategory(id);
  const [row] = await db
    .update(workCategories)
    .set(c.req.valid('json'))
    .where(eq(workCategories.id, id))
    .returning();
  if (!row) throw notFound('Work category');
  Revalidation.dispatch(
    Revalidation.merge(before, await Revalidation.collectWorkCategory(id)),
    'work_category.update',
  );
  return c.json({ success: true, data: row });
});

r.put('/reorder', validate('json', z.object({ ids: z.array(z.string().uuid()).min(1) })), async (c) => {
  const { ids } = c.req.valid('json');
  const rows = await db.select({ id: workCategories.id }).from(workCategories);
  if (rows.length !== ids.length || rows.some((row) => !ids.includes(row.id)))
    throw new AppError(400, 'INVALID_ORDER', 'Send every category id exactly once');
  const values = sql.join(
    ids.map((id, position) => sql`(${id}::uuid, ${position}::int)`),
    sql`, `,
  );
  await db.execute(
    sql`UPDATE ${workCategories} SET position = v.ord, updated_at = now() FROM (VALUES ${values}) AS v(id, ord) WHERE ${workCategories.id} = v.id`,
  );
  const targets = await Promise.all(ids.map((id) => Revalidation.collectWorkCategory(id)));
  Revalidation.dispatch(Revalidation.merge(...targets), 'work_category.reorder');
  return c.json({ success: true, data: { reordered: ids.length } });
});

r.delete('/:id', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const [used] = await db
    .select({ total: count() })
    .from(workItemCategories)
    .where(eq(workItemCategories.categoryId, id));
  if ((used?.total ?? 0) > 0)
    throw new AppError(409, 'CATEGORY_IN_USE', 'Remove this category from Work items first');
  const [row] = await db
    .delete(workCategories)
    .where(eq(workCategories.id, id))
    .returning({ id: workCategories.id });
  if (!row) throw notFound('Work category');
  return c.json({ success: true, data: { deleted: true } });
});

export default r;
