import { Hono } from 'hono';
import { notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { slugParam } from '../../validators/common.validator';
import { cached, siteCacheKey } from '../../services/cache.service';
import { sitePage, sitePages } from '../../services/solutionPage.service';
import { toJson } from '../../services/servicePage.service';
import type { AppEnv } from '../../types';

const TTL = 300;
const r = new Hono<AppEnv>();

// GET /public/solution-pages — this website's pages, listing fields only (menu, cards, sitemap)
r.get('/', async (c) => {
  const site = c.get('site');
  const data = await cached(siteCacheKey(site.id, 'solution-pages'), TTL, async () =>
    (await sitePages(site.id)).map(({ groupId: _g, groupPublished: _p, imageUrl: _i, ...p }) => p),
  );
  return c.json({ success: true, data });
});

// GET /public/solution-pages/:slug — the whole page in the website's solutionPage.schema.ts shape.
// 404 when there is no such page, it is a draft, or this website does not show it.
// Never 403: the website's getSolutionPage only treats 404 as "no page".
r.get('/:slug', validate('param', slugParam), async (c) => {
  const site = c.get('site');
  const { slug } = c.req.valid('param');
  const data = await cached(siteCacheKey(site.id, 'solution-page', slug), TTL, async () => {
    const page = await sitePage(site.id, slug);
    if (!page) throw notFound('Solution page');
    return toJson(page);
  });
  return c.json({ success: true, data });
});

export default r;
