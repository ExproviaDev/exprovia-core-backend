import { Hono } from 'hono';
import { count, eq, ilike, or } from 'drizzle-orm';
import { db } from '../../config/db';
import { locationPages, services } from '../../db/schema';
import { notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { cleanHtml } from '../../lib/html';
import { likePattern, offsetOf, pageMeta, sortable } from '../../lib/pagination';
import { requireRole } from '../../middlewares/rbac';
import { idParam } from '../../validators/common.validator';
import { listQuery } from '../../validators/admin.validator';
import { createServiceSchema, updateServiceSchema } from '../../validators/content.validator';
import { deleteMappings } from '../../services/entity.service';
import { Revalidation } from '../../services/revalidation.service';
import type { AppEnv } from '../../types';

// ?sortBy=updatedAt|createdAt|title|slug&sortOrder=asc|desc
const sort = sortable(
  {
    updatedAt: services.updatedAt,
    createdAt: services.createdAt,
    title: services.title,
    slug: services.slug,
  },
  'updatedAt',
);
const serviceListQuery = listQuery.extend(sort.schema);

const r = new Hono<AppEnv>();
r.use('*', requireRole('CONTENT_WRITER'));

// LIST  GET /admin/services?page=1&limit=20&q=cloud&sortBy=title&sortOrder=asc
r.get('/', validate('query', serviceListQuery), async (c) => {
  const { page, limit, q, sortBy, sortOrder } = c.req.valid('query');
  const where = q
    ? or(ilike(services.title, likePattern(q)), ilike(services.slug, likePattern(q)))
    : undefined;
  const [rows, totalRes] = await Promise.all([
    // list-এ fullContentHtml আনি না — শুধু টেবিলে দেখানোর column
    db
      .select({
        id: services.id,
        slug: services.slug,
        title: services.title,
        iconName: services.iconName,
        shortDescription: services.shortDescription,
        updatedAt: services.updatedAt,
      })
      .from(services)
      .where(where)
      .orderBy(...sort.orderBy(sortBy, sortOrder, services.id))
      .limit(limit)
      .offset(offsetOf(page, limit)),
    db.select({ total: count() }).from(services).where(where),
  ]);
  return c.json({ success: true, data: rows, meta: pageMeta(page, limit, totalRes[0]?.total ?? 0) });
});

// DETAIL
r.get('/:id', validate('param', idParam), async (c) => {
  const [row] = await db
    .select()
    .from(services)
    .where(eq(services.id, c.req.valid('param').id));
  if (!row) throw notFound('Service');
  return c.json({ success: true, data: row });
});

// CREATE — নতুন service কোনো site-এ mapped না, তাই revalidation লাগে না
r.post('/', validate('json', createServiceSchema), async (c) => {
  const body = c.req.valid('json');
  const [row] = await db
    .insert(services)
    .values({ ...body, fullContentHtml: cleanHtml(body.fullContentHtml) })
    .returning();
  return c.json({ success: true, data: row }, 201);
});

// UPDATE
r.patch('/:id', validate('param', idParam), validate('json', updateServiceSchema), async (c) => {
  const { id } = c.req.valid('param');
  const body = c.req.valid('json');
  const before = await Revalidation.collect('SERVICE', id);
  const [row] = await db
    .update(services)
    .set({ ...body, ...(body.fullContentHtml ? { fullContentHtml: cleanHtml(body.fullContentHtml) } : {}) })
    .where(eq(services.id, id))
    .returning();
  if (!row) throw notFound('Service');
  const after = await Revalidation.collect('SERVICE', id);
  Revalidation.dispatch(Revalidation.merge(before, after), 'service.update');
  return c.json({ success: true, data: row });
});

// DELETE — service + তার location page + সবার mapping
r.delete('/:id', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  // collect before deleting: its city pages go too, so the sites that showed them must refresh as well
  const locs = await db
    .select({ id: locationPages.id })
    .from(locationPages)
    .where(eq(locationPages.serviceId, id));
  const target = Revalidation.merge(
    await Revalidation.collect('SERVICE', id),
    ...(await Promise.all(locs.map((l) => Revalidation.collect('LOCATION', l.id)))),
  );
  const deleted = await db.transaction(async (tx) => {
    await deleteMappings(
      tx,
      'LOCATION',
      locs.map((l) => l.id),
    );
    await deleteMappings(tx, 'SERVICE', [id]);
    const [row] = await tx.delete(services).where(eq(services.id, id)).returning({ id: services.id });
    return row;
  });
  if (!deleted) throw notFound('Service');
  Revalidation.dispatch(target, 'service.delete');
  return c.json({ success: true, data: { deleted: true } });
});

export default r;
