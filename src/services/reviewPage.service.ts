import { and, asc, avg, count, eq } from 'drizzle-orm';
import { db } from '../config/db';
import { contentSiteMappings as m, reviews } from '../db/schema';

/*
 * Reviews as the website wants them (exprovia-web-frontend src/schemas/review.schema.ts):
 * the reviews published and mapped to this site, in its Mappings order.
 */

const onSite = (siteId: string) =>
  and(eq(m.siteId, siteId), eq(m.entityType, 'REVIEW'), eq(m.entityId, reviews.id));
const live = eq(reviews.status, 'published');

/** GET /public/reviews: [{ id, name, project, quote, rating, avatarUrl, tone, featured }] */
export async function reviewList(siteId: string) {
  const rows = await db
    .select({
      id: reviews.slug,
      name: reviews.name,
      project: reviews.project,
      quote: reviews.quote,
      rating: reviews.rating,
      avatarUrl: reviews.avatarUrl,
      tone: reviews.tone,
      featured: m.isFeatured,
    })
    .from(reviews)
    .innerJoin(m, onSite(siteId))
    .where(live)
    .orderBy(asc(m.displayOrder), asc(reviews.slug));
  return rows;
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
