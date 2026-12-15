import { Hono } from 'hono';
import { cached, siteCacheKey } from '../../services/cache.service';
import { reviewFeatured, reviewList, reviewSummary } from '../../services/reviewPage.service';
import { validate } from '../../lib/validate';
import { publicReviewsQuery } from '../../validators/review.validator';
import type { AppEnv } from '../../types';

const TTL = 300;

const r = new Hono<AppEnv>();

/**
 * GET /reviews: this site's published reviews, in its Mappings order, a page at a time
 * (12 unless ?limit=; the next page: &cursor=<meta.nextCursor>); featured from Mappings
 */
r.get('/', validate('query', publicReviewsQuery), async (c) => {
  const site = c.get('site');
  const q = c.req.valid('query');
  const key = siteCacheKey(site.id, 'reviews', String(q.limit), c.req.query('cursor') ?? 'first');
  const { items, nextCursor } = await cached(key, TTL, () => reviewList(site.id, q));
  return c.json({ success: true, data: items, meta: { nextCursor, hasMore: nextCursor !== null } });
});

/** GET /reviews/featured: the home page reviews (featured in Mappings), in order, at most 6 */
r.get('/featured', async (c) => {
  const site = c.get('site');
  const data = await cached(siteCacheKey(site.id, 'reviews-featured'), TTL, () => reviewFeatured(site.id));
  return c.json({ success: true, data });
});

/** GET /reviews/summary: { average, count } of those reviews ("4.9 average across 12 reviews") */
r.get('/summary', async (c) => {
  const site = c.get('site');
  const data = await cached(siteCacheKey(site.id, 'reviews-summary'), TTL, () => reviewSummary(site.id));
  return c.json({ success: true, data });
});

export default r;
