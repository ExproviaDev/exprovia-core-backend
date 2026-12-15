import { Hono } from 'hono';
import { notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { cached, siteCacheKey } from '../../services/cache.service';
import { caseStudyDetail, caseStudyList } from '../../services/caseStudyPage.service';
import { publicCaseStudiesQuery } from '../../validators/caseStudy.validator';
import { slugParam } from '../../validators/common.validator';
import type { AppEnv } from '../../types';

const TTL = 300;

const r = new Hono<AppEnv>();

/**
 * GET /case-studies: this site's published case studies, in its Mappings order; featured from Mappings.
 * ?limit= gives a page at a time (the next: &cursor=<meta.nextCursor>); without it, every one as before.
 */
r.get('/', validate('query', publicCaseStudiesQuery), async (c) => {
  const site = c.get('site');
  const q = c.req.valid('query');
  const key = siteCacheKey(
    site.id,
    'case-studies',
    q.limit ? String(q.limit) : 'all',
    c.req.query('cursor') ?? 'first',
  );
  const { items, nextCursor } = await cached(key, TTL, () => caseStudyList(site.id, q));
  return c.json({ success: true, data: items, meta: { nextCursor, hasMore: nextCursor !== null } });
});

/** GET /case-studies/:slug: the whole page; 404 when it is missing, a draft, or not on this site */
r.get('/:slug', validate('param', slugParam), async (c) => {
  const site = c.get('site');
  const { slug } = c.req.valid('param');
  const data = await cached(siteCacheKey(site.id, 'case-study', slug), TTL, () =>
    caseStudyDetail(site.id, slug),
  );
  if (!data) throw notFound('Case study');
  return c.json({ success: true, data });
});

export default r;
