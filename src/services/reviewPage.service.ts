import { and, asc, avg, count, eq } from 'drizzle-orm';
import { db } from '../config/db';
import { contentSiteMappings as m, REVIEW_FEATURED_LIMIT, reviews, workItems } from '../db/schema';
import { nearestTone } from './solutionPage.service';

/*
 * Reviews as the website wants them (exprovia-web-frontend src/schemas/review.schema.ts):
 * the reviews published and mapped to this site, in its Mappings order.
 */

const onSite = (siteId: string) =>
  and(eq(m.siteId, siteId), eq(m.entityType, 'REVIEW'), eq(m.entityId, reviews.id));
const live = eq(reviews.status, 'published');

/**
 * GET /public/reviews: [{ id, name, project, quote, rating, avatarUrl, tone, color, featured }].
 * project = the headline of its Work item while that item is live. tone = the website tone (p, s, t)
 * nearest to its colour, and color the exact #RRGGBB; both null = the website picks by position.
 */
export async function reviewList(siteId: string, opts: { featuredOnly?: boolean } = {}) {
  const rows = await db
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
    })
    .from(reviews)
    .innerJoin(m, onSite(siteId))
    .leftJoin(workItems, eq(workItems.id, reviews.workId))
    .where(opts.featuredOnly ? and(live, eq(m.isFeatured, true)) : live)
    .orderBy(asc(m.displayOrder), asc(reviews.createdAt), asc(reviews.id))
    .limit(opts.featuredOnly ? REVIEW_FEATURED_LIMIT : 10_000);
  return rows.map(({ workHeadline, workStatus, color, ...r }) => ({
    id: r.id,
    name: r.name,
    project: workStatus === 'published' ? workHeadline : null,
    quote: r.quote,
    rating: r.rating,
    avatarUrl: r.avatarUrl,
    tone: color ? nearestTone(color) : null,
    color,
    featured: r.featured,
  }));
}

/** GET /public/reviews/featured: the home page reviews of this site (featured in Mappings), at most 6 */
export const reviewFeatured = (siteId: string) => reviewList(siteId, { featuredOnly: true });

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
