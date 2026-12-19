import { Hono } from 'hono';
import { and, asc, count, eq, getTableColumns, ne, sql } from 'drizzle-orm';
import { db } from '../../config/db';
import { careerDepartments, careerJobs } from '../../db/schema';
import { AppError, notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { requireRole } from '../../middlewares/rbac';
import { refreshDepartments } from '../../services/careerRevalidation';
import { idParam } from '../../validators/common.validator';
import { departmentSchema, updateDepartmentSchema } from '../../validators/career.validator';
import { reorderIdsSchema } from '../../validators/service.validator';
import type { AppEnv } from '../../types';

// Careers departments (the job board's tabs): HR and super admins. One list for every website.
const r = new Hono<AppEnv>();
r.use('*', requireRole('HR'));

const slugTaken = () =>
  new AppError(409, 'SLUG_TAKEN', 'Another department already uses this slug', [
    { path: 'slug', message: 'Another department already uses this slug' },
  ]);

async function assertSlugFree(slug: string, exceptId?: string) {
  const [hit] = await db
    .select({ id: careerDepartments.id })
    .from(careerDepartments)
    .where(and(eq(careerDepartments.slug, slug), exceptId ? ne(careerDepartments.id, exceptId) : undefined));
  if (hit) throw slugTaken();
}

// GET /admin/careers/departments — in order, each with how many jobs use it
r.get('/', async (c) => {
  const data = await db
    .select({ ...getTableColumns(careerDepartments), jobCount: count(careerJobs.id) })
    .from(careerDepartments)
    .leftJoin(careerJobs, eq(careerJobs.departmentId, careerDepartments.id))
    .groupBy(careerDepartments.id)
    .orderBy(asc(careerDepartments.position), asc(careerDepartments.label));
  return c.json({ success: true, data });
});

r.get('/:id', validate('param', idParam), async (c) => {
  const [row] = await db
    .select()
    .from(careerDepartments)
    .where(eq(careerDepartments.id, c.req.valid('param').id));
  if (!row) throw notFound('Department');
  return c.json({ success: true, data: row });
});

// POST /admin/careers/departments — at the end of the list
r.post('/', validate('json', departmentSchema), async (c) => {
  const body = c.req.valid('json');
  await assertSlugFree(body.slug);
  const [last] = await db
    .select({ v: sql<number>`coalesce(max(${careerDepartments.position}), -1)` })
    .from(careerDepartments);
  const [row] = await db
    .insert(careerDepartments)
    .values({ ...body, position: Number(last?.v ?? -1) + 1 })
    .returning();
  await refreshDepartments('career-department.create');
  return c.json({ success: true, data: row }, 201);
});

r.patch('/:id', validate('param', idParam), validate('json', updateDepartmentSchema), async (c) => {
  const { id } = c.req.valid('param');
  const body = c.req.valid('json');
  if (body.slug) await assertSlugFree(body.slug, id);
  const [row] = await db
    .update(careerDepartments)
    .set({ ...body, updatedAt: new Date() })
    .where(eq(careerDepartments.id, id))
    .returning();
  if (!row) throw notFound('Department');
  await refreshDepartments('career-department.update');
  return c.json({ success: true, data: row });
});

// PUT /admin/careers/departments/reorder { ids } — every department once, in the new order
r.put('/reorder', validate('json', reorderIdsSchema), async (c) => {
  const { ids } = c.req.valid('json');
  const rows = await db.select({ id: careerDepartments.id }).from(careerDepartments);
  if (rows.length !== ids.length || rows.some((row) => !ids.includes(row.id)))
    throw new AppError(400, 'INVALID_ORDER', 'Send every department id exactly once');
  const values = sql.join(
    ids.map((id, position) => sql`(${id}::uuid, ${position}::int)`),
    sql`, `,
  );
  await db.execute(
    sql`UPDATE ${careerDepartments} SET position = v.ord, updated_at = now() FROM (VALUES ${values}) AS v(id, ord) WHERE ${careerDepartments.id} = v.id`,
  );
  await refreshDepartments('career-department.reorder');
  return c.json({ success: true, data: { reordered: ids.length } });
});

// DELETE /admin/careers/departments/:id — only when no job uses it (archived jobs count too)
r.delete('/:id', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const [used] = await db.select({ n: count() }).from(careerJobs).where(eq(careerJobs.departmentId, id));
  const n = Number(used?.n ?? 0);
  if (n > 0)
    throw new AppError(
      409,
      'DEPARTMENT_IN_USE',
      `Used by ${n} job${n === 1 ? '' : 's'}. Move them to another department first.`,
      { jobCount: n },
    );
  const [row] = await db
    .delete(careerDepartments)
    .where(eq(careerDepartments.id, id))
    .returning({ id: careerDepartments.id });
  if (!row) throw notFound('Department');
  await refreshDepartments('career-department.delete');
  return c.json({ success: true, data: { deleted: true } });
});

export default r;
