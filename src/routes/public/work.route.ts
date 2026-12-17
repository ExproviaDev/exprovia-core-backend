import { Hono } from 'hono';
import { z } from 'zod';
import { cursorParam, isRealTimestamp, UUID_RE } from '../../lib/cursor';
import { notFound } from '../../lib/errors';
import { searchQuery } from '../../lib/pagination';
import { validate } from '../../lib/validate';
import { slugParam } from '../../validators/common.validator';
import { cached, siteCacheKey } from '../../services/cache.service';
import { workCards, workIndustries, workPage } from '../../services/workPage.service';
import {
  WORK_SORTS,
  workCardPage,
  workFeatured,
  workFilters,
  type WorkCursor,
} from '../../services/workList.service';
import type { AppEnv } from '../../types';

const r = new Hono<AppEnv>();

const slugFilter = z
  .string()
  .trim()
  .regex(/^[a-z][a-z0-9-]*$/, 'A slug from GET /work/filters')
  .max(160)
  .optional();

export const workPublicListQuery = z.object({
  featured: z.enum(['true', 'false']).optional(),
  industry: slugFilter,
});

/** ?cursor= of /work/cards: meta.nextCursor of the page before, made for the same sort */
const workCursor = cursorParam<WorkCursor>((p) => {
  const [sort, key, id] = p;
  if (typeof key !== 'string' || typeof id !== 'string' || !UUID_RE.test(id)) return null;
  if (sort === 'newest' && isRealTimestamp(key)) return { sort, createdAt: key, id };
  if (sort === 'az' && key.length <= 300) return { sort, title: key, id };
  return null;
});

export const workCardsQuery = z
  .object({
    q: searchQuery,
    industry: slugFilter,
    platform: slugFilter,
    plugin: slugFilter,
    sort: z.enum(WORK_SORTS).default('newest'),
    limit: z.coerce.number().int().min(1).max(48).default(12),
    cursor: workCursor.optional(),
  })
  .superRefine((v, ctx) => {
    // a cursor of the other sort would skip or repeat cards
    if (v.cursor && v.cursor.sort !== v.sort)
      ctx.addIssue({
        code: 'custom',
        path: ['cursor'],
        message: 'This cursor is for another sort: start again without it',
      });
  });

/**
 * GET /work/cards — the /work grid: 12 cards a page, searched, filtered and sorted here. Send what the
 * visitor picked; for the next page the same query plus &cursor=<meta.nextCursor>.
 */
r.get('/cards', validate('query', workCardsQuery), async (c) => {
  const site = c.get('site');
  const query = c.req.valid('query');
  const raw = c.req.query();
  const key = siteCacheKey(
    site.id,
    'work-cards',
    query.sort,
    String(query.limit),
    `q=${(query.q ?? '').toLowerCase()}`,
    `i=${query.industry ?? ''}`,
    `p=${query.platform ?? ''}`,
    `g=${query.plugin ?? ''}`,
    raw.cursor ?? 'first',
  );
  const { items, total, nextCursor } = await cached(key, 300, () => workCardPage(site.id, query));
  return c.json({ success: true, data: items, meta: { total, nextCursor, hasMore: nextCursor !== null } });
});

/** GET /work/featured — the home page projects: at most 4, in this site's order */
r.get('/featured', async (c) => {
  const site = c.get('site');
  const data = await cached(siteCacheKey(site.id, 'work-featured'), 300, () => workFeatured(site.id));
  return c.json({ success: true, data });
});

/** GET /work/filters — what the filters and the popular chips offer, with counts */
r.get('/filters', async (c) => {
  const site = c.get('site');
  const data = await cached(siteCacheKey(site.id, 'work-filters'), 300, () => workFilters(site.id));
  return c.json({ success: true, data });
});

r.get('/', validate('query', workPublicListQuery), async (c) => {
  const site = c.get('site');
  const { featured, industry } = c.req.valid('query');
  const data = await cached(
    siteCacheKey(site.id, `work:${featured ?? 'all'}:${industry ?? 'all-industries'}`),
    300,
    () =>
      workCards(site.id, {
        featured: featured === undefined ? undefined : featured === 'true',
        industry,
      }),
  );
  return c.json({ success: true, data });
});

r.get('/industries', async (c) => {
  const site = c.get('site');
  const data = await cached(siteCacheKey(site.id, 'work-industries'), 300, () => workIndustries(site.id));
  return c.json({ success: true, data });
});

r.get('/:slug', validate('param', slugParam), async (c) => {
  const site = c.get('site');
  const { slug } = c.req.valid('param');
  const data = await cached(siteCacheKey(site.id, 'work-item', slug), 300, () => workPage(site.id, slug));
  if (!data) throw notFound('Work item');
  return c.json({ success: true, data });
});

export default r;
