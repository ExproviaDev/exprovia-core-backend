import { Hono } from 'hono';
import { notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { cached, siteCacheKey } from '../../services/cache.service';
import {
  insightCategoriesPublic,
  insightDetail,
  insightHome,
  insightList,
} from '../../services/insightPage.service';
import { slugParam } from '../../validators/common.validator';
import { publicInsightsQuery } from '../../validators/insight.validator';
import type { AppEnv } from '../../types';

/**
 * GET /insights: this site's published articles, newest first, one page at a time
 * (?limit=12, then ?limit=12&cursor=<meta.nextCursor>; ?category=, ?featured=true). No limit: every article.
 */
const r = new Hono<AppEnv>();
r.get('/', validate('query', publicInsightsQuery), async (c) => {
  const site = c.get('site');
  const q = c.req.valid('query');
  const key = siteCacheKey(
    site.id,
    'insights',
    q.limit ? String(q.limit) : 'all',
    q.category ?? '*',
    q.featured ?? '*',
    c.req.query('cursor') ?? 'first',
  );
  const { items, nextCursor } = await cached(key, 300, () => insightList(site, q));
  return c.json({ success: true, data: items, meta: { nextCursor, hasMore: nextCursor !== null } });
});

/** GET /insights/:slug: the whole article; 404 when it is a draft, on another site or missing */
r.get('/:slug', validate('param', slugParam), async (c) => {
  const site = c.get('site');
  const { slug } = c.req.valid('param');
  const data = await cached(siteCacheKey(site.id, 'insight', slug), 300, () => insightDetail(site, slug));
  if (!data) throw notFound('Article');
  return c.json({ success: true, data });
});
export default r;

/** GET /insight-categories: the categories this site has a published article in, in the admin's order */
export const insightCategoriesRoute = new Hono<AppEnv>();
insightCategoriesRoute.get('/', async (c) => {
  const site = c.get('site');
  const data = await cached(siteCacheKey(site.id, 'insight-categories'), 300, () =>
    insightCategoriesPublic(site),
  );
  return c.json({ success: true, data });
});

/** GET /home-insights: only the articles the admin put on the home page (at most 6), in the Mappings order */
export const homeInsightsRoute = new Hono<AppEnv>();
homeInsightsRoute.get('/', async (c) => {
  const site = c.get('site');
  const data = await cached(siteCacheKey(site.id, 'home-insights'), 300, () => insightHome(site));
  return c.json({ success: true, data });
});
