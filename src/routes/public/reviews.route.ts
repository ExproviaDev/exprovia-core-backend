import { Hono } from 'hono';
import { cached, siteCacheKey } from '../../services/cache.service';
import { reviewList, reviewSummary } from '../../services/reviewPage.service';
import type { AppEnv } from '../../types';

const TTL = 300;

const r = new Hono<AppEnv>();

/** GET /reviews: this site's published reviews, in its Mappings order; featured from Mappings */
r.get('/', async (c) => {
  const site = c.get('site');
  const data = await cached(siteCacheKey(site.id, 'reviews'), TTL, () => reviewList(site.id));
  return c.json({ success: true, data });
});

/** GET /reviews/summary: { average, count } of those reviews ("4.9 average across 12 reviews") */
r.get('/summary', async (c) => {
  const site = c.get('site');
  const data = await cached(siteCacheKey(site.id, 'reviews-summary'), TTL, () => reviewSummary(site.id));
  return c.json({ success: true, data });
});

export default r;
