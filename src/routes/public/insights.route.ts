import { Hono } from 'hono';
import { notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { cached, siteCacheKey } from '../../services/cache.service';
import { insightCategoriesPublic, insightDetail, insightList } from '../../services/insightPage.service';
import { slugParam } from '../../validators/common.validator';
import { publicInsightsQuery } from '../../validators/insight.validator';
import type { AppEnv } from '../../types';

/** GET /insights: this site's published articles, newest first (?limit=6 for the home page) */
const r = new Hono<AppEnv>();
r.get('/', validate('query', publicInsightsQuery), async (c) => {
  const site = c.get('site');
  const { limit } = c.req.valid('query');
  const data = await cached(siteCacheKey(site.id, 'insights', limit ? String(limit) : 'all'), 300, () =>
    insightList(site, limit),
  );
  return c.json({ success: true, data });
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
