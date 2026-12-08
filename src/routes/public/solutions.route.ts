import { Hono } from 'hono';
import { z } from 'zod';
import { notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { slugParam } from '../../validators/common.validator';
import { cached, siteCacheKey } from '../../services/cache.service';
import { toJson } from '../../services/servicePage.service';
import { sitePage, siteSolutionGroups, siteSolutionMenu } from '../../services/solutionPage.service';
import type { AppEnv } from '../../types';

const TTL = 300;

export const solutionGroupsQuery = z.object({
  /** true: only the groups on the home page (Mappings → Solution groups → On the home page) */
  featured: z.enum(['true', 'false']).optional(),
});

const r = new Hono<AppEnv>();

/**
 * GET /public/solutions — the /solutions page: this site's groups in its order, each with its pages.
 * ?featured=true → only the home page groups (Industries, Goals …). A group with no page here is left out.
 */
r.get('/', validate('query', solutionGroupsQuery), async (c) => {
  const site = c.get('site');
  const featured = c.req.valid('query').featured === 'true';
  const key = siteCacheKey(site.id, featured ? 'solutions-home' : 'solutions');
  const data = await cached(key, TTL, () => siteSolutionGroups(site.id, featured));
  return c.json({ success: true, data });
});

// GET /public/solutions/menu — only what the mega menu needs (at most 7 pages a column)
r.get('/menu', async (c) => {
  const site = c.get('site');
  const data = await cached(siteCacheKey(site.id, 'solution-menu'), TTL, () => siteSolutionMenu(site.id));
  return c.json({ success: true, data });
});

// GET /public/solutions/:slug — one whole page, the same as /public/solution-pages/:slug.
// 404 when there is no such page, it is a draft, or this website does not show it (never 403).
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
