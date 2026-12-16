import { Hono } from 'hono';
import { and, count, eq, ilike, or } from 'drizzle-orm';
import { db } from '../../config/db';
import { reviews, workItems } from '../../db/schema';
import { notFound } from '../../lib/errors';
import { likePattern } from '../../lib/pagination';
import { keyOf, keysetPage, keysOf } from '../../lib/keyset';
import { validate } from '../../lib/validate';
import { requireRole } from '../../middlewares/rbac';
import { deleteMappings, unfeature } from '../../services/entity.service';
import { Revalidation } from '../../services/revalidation.service';
import { mappedSiteIds, setSites } from '../../services/siteAccess.service';
import { idParam } from '../../validators/common.validator';
import { createReviewSchema, reviewListQuery, updateReviewSchema } from '../../validators/review.validator';
import { siteIdsSchema } from '../../validators/service.validator';
import type { AppEnv } from '../../types';

// Client reviews: content writers and super admins. Order and featured per website: Mappings.
const r = new Hono<AppEnv>();
r.use('*', requireRole('CONTENT_WRITER'));

const withSites = { siteIds: mappedSiteIds('REVIEW', reviews.id) };

async function current(id: string) {
  const [row] = await db.select().from(reviews).where(eq(reviews.id, id));
  if (!row) throw notFound('Review');
  return row;
}

// GET /admin/reviews?q=&status=&page=&limit= — last changed first; each row has its siteIds
r.get('/', validate('query', reviewListQuery), async (c) => {
  const { q, status, cursor, limit } = c.req.valid('query');
  const where = and(
    q
      ? or(
          ilike(reviews.name, likePattern(q)),
          ilike(reviews.quote, likePattern(q)),
          ilike(workItems.headline, likePattern(q)),
        )
      : undefined,
    status ? eq(reviews.status, status) : undefined,
  );
  const spec = {
    sig: 'reviews',
    keys: [keyOf(reviews.updatedAt, 'desc'), keyOf(reviews.name, 'asc'), keyOf(reviews.id, 'asc')],
  };
  const [page, [total]] = await Promise.all([
    keysetPage(spec, { cursor, limit }, (p) =>
      db
        .select({
          __key: keysOf(spec),
          id: reviews.id,
          name: reviews.name,
          workId: reviews.workId,
          project: workItems.headline, // the Work item's headline, for the list
          quote: reviews.quote,
          rating: reviews.rating,
          avatarUrl: reviews.avatarUrl,
          color: reviews.color,
          status: reviews.status,
          updatedAt: reviews.updatedAt,
          ...withSites,
        })
        .from(reviews)
        .leftJoin(workItems, eq(workItems.id, reviews.workId))
        .where(and(where, p.where))
        .orderBy(...p.orderBy)
        .limit(p.limit),
    ),
    db
      .select({ total: count() })
      .from(reviews)
      .leftJoin(workItems, eq(workItems.id, reviews.workId))
      .where(where),
  ]);
  return c.json({
    success: true,
    data: page.data,
    meta: { limit, total: Number(total?.total ?? 0), ...page.cursors },
  });
});

// POST /admin/reviews — a draft, on no website yet
r.post('/', validate('json', createReviewSchema), async (c) => {
  const [row] = await db.insert(reviews).values(c.req.valid('json')).returning();
  return c.json({ success: true, data: { ...row, siteIds: [] } }, 201);
});

// GET /admin/reviews/:id — the row and its siteIds
r.get('/:id', validate('param', idParam), async (c) => {
  const [row] = await db
    .select({ review: reviews, ...withSites })
    .from(reviews)
    .where(eq(reviews.id, c.req.valid('param').id));
  if (!row) throw notFound('Review');
  return c.json({ success: true, data: { ...row.review, siteIds: row.siteIds } });
});

// PATCH /admin/reviews/:id — a live review refreshes the websites that show it
r.patch('/:id', validate('param', idParam), validate('json', updateReviewSchema), async (c) => {
  const { id } = c.req.valid('param');
  const before = await current(id);
  const target = await Revalidation.collect('REVIEW', id);
  const [row] = await db
    .update(reviews)
    .set({ ...c.req.valid('json'), updatedAt: new Date() })
    .where(eq(reviews.id, id))
    .returning();
  if (before.status === 'published') Revalidation.dispatch(target, 'review.update');
  return c.json({ success: true, data: row });
});

// PUT /admin/reviews/:id/sites { siteIds } — the old and the new websites refresh
r.put('/:id/sites', validate('param', idParam), validate('json', siteIdsSchema), async (c) => {
  const { id } = c.req.valid('param');
  await current(id);
  const before = await Revalidation.collect('REVIEW', id);
  const { after } = await setSites('REVIEW', id, c.req.valid('json').siteIds);
  Revalidation.dispatch(Revalidation.merge(before, await Revalidation.collect('REVIEW', id)), 'review.sites');
  return c.json({ success: true, data: { siteIds: after } });
});

r.post('/:id/publish', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const review = await current(id);
  const [row] = await db
    .update(reviews)
    .set({ status: 'published', publishedAt: review.publishedAt ?? new Date(), updatedAt: new Date() })
    .where(eq(reviews.id, id))
    .returning();
  Revalidation.dispatch(await Revalidation.collect('REVIEW', id), 'review.publish');
  return c.json({ success: true, data: row });
});

r.post('/:id/unpublish', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  await current(id);
  const row = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(reviews)
      .set({ status: 'draft', updatedAt: new Date() })
      .where(eq(reviews.id, id))
      .returning();
    // offline: it gives up its Featured and home page places on every website
    await unfeature(tx, 'REVIEW', id);
    return updated;
  });
  Revalidation.dispatch(await Revalidation.collect('REVIEW', id), 'review.unpublish');
  return c.json({ success: true, data: row });
});

// DELETE /admin/reviews/:id — the review and its website rows together
r.delete('/:id', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const target = await Revalidation.collect('REVIEW', id); // before the delete
  const deleted = await db.transaction(async (tx) => {
    await deleteMappings(tx, 'REVIEW', [id]);
    const [row] = await tx.delete(reviews).where(eq(reviews.id, id)).returning({ id: reviews.id });
    return row;
  });
  if (!deleted) throw notFound('Review');
  Revalidation.dispatch(target, 'review.delete');
  return c.json({ success: true, data: { deleted: true } });
});

export default r;
