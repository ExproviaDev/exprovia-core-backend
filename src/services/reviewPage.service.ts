import { and, asc, avg, count, eq, sql, type SQL } from 'drizzle-orm';
import { db } from '../config/db';
import { contentSiteMappings as m, REVIEW_FEATURED_LIMIT, reviews, workItems } from '../db/schema';
import { encodeCursor } from '../lib/cursor';
import type { ReviewCursor } from '../validators/review.validator';
import { nearestTone } from './solutionPage.service';

/*
 * Reviews as the website wants them (exprovia-web-frontend src/schemas/review.schema.ts):
 * the reviews published and mapped to this site, in its Mappings order.
 */

const onSite = (siteId: string) =>
  and(eq(m.siteId, siteId), eq(m.entityType, 'REVIEW'), eq(m.entityId, reviews.id));
const live = eq(reviews.status, 'published');

/**
 * This site's live reviews in its Mappings order (then created time, then id), as rows with their sort
 * key. `where` narrows them (the featured ones); `limit` is how many to read.
 */
async function reviewRows(siteId: string, where: SQL | undefined, limit: number) {
  return db
    .select({
      id: reviews.id,
      name: reviews.name,
      workHeadline: workItems.headline,
      workStatus: workItems.status,
      quote: reviews.quote,
      rating: reviews.rating,
      avatarUrl: reviews.avatarUrl,
      color: reviews.color,
      featured: m.isFeatured,
      // the sort key, for the next page's cursor; created_at as text keeps its microseconds
      order: m.displayOrder,
      createdKey: sql<string>`${reviews.createdAt}::text`,
    })
    .from(reviews)
    .innerJoin(m, onSite(siteId))
    .leftJoin(workItems, eq(workItems.id, reviews.workId))
    .where(and(live, where))
    .orderBy(asc(m.displayOrder), asc(reviews.createdAt), asc(reviews.id))
    .limit(limit);
}

/**
 * One review for the website: { id, name, project, quote, rating, avatarUrl, tone, color, featured }.
 * project = the headline of its Work item while that item is live. tone = the website tone (p, s, t)
 * nearest to its colour, and color the exact #RRGGBB; both null = the website picks by position.
 */
function reviewOut(r: Awaited<ReturnType<typeof reviewRows>>[number]) {
  return {
    id: r.id,
    name: r.name,
    project: r.workStatus === 'published' ? r.workHeadline : null,
    quote: r.quote,
    rating: r.rating,
    avatarUrl: r.avatarUrl,
    tone: r.color ? nearestTone(r.color) : null,
    color: r.color,
    featured: r.featured,
  };
}

/**
 * GET /public/reviews: one page of this site's reviews (limit, default 12), after the cursor if given.
 * nextCursor is null on the last page. The cursor is the last review's sort key, so a review added
 * meanwhile never shifts or repeats the next page.
 */
export async function reviewList(siteId: string, q: { limit: number; cursor?: ReviewCursor }) {
  const after = q.cursor
    ? sql`(${m.displayOrder}, ${reviews.createdAt}, ${reviews.id}) > (${q.cursor.order}, ${q.cursor.createdAt}::timestamptz, ${q.cursor.id}::uuid)`
    : undefined;
  const rows = await reviewRows(siteId, after, q.limit + 1);
  const page = rows.slice(0, q.limit);
  const last = page.at(-1);
  const nextCursor =
    rows.length > q.limit && last ? encodeCursor([last.order, last.createdKey, last.id]) : null;
  return { items: page.map(reviewOut), nextCursor };
}

/** GET /public/reviews/featured: the home page reviews of this site (featured in Mappings), at most 6 */
export async function reviewFeatured(siteId: string) {
  return (await reviewRows(siteId, eq(m.isFeatured, true), REVIEW_FEATURED_LIMIT)).map(reviewOut);
}

/**
 * GET /public/reviews/summary: { average, count } of the reviews this site shows.
 * average is rounded to one decimal (4.9); null while there is no review.
 */
export async function reviewSummary(siteId: string) {
  const [row] = await db
    .select({ average: avg(reviews.rating), count: count() })
    .from(reviews)
    .innerJoin(m, onSite(siteId))
    .where(live);
  const total = Number(row?.count ?? 0);
  return {
    average: total ? Math.round(Number(row!.average) * 10) / 10 : null,
    count: total,
  };
}
