import { Hono } from 'hono';
import { notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { cached, siteCacheKey } from '../../services/cache.service';
import { caseStudyDetail, caseStudyList } from '../../services/caseStudyPage.service';
import { slugParam } from '../../validators/common.validator';
import type { AppEnv } from '../../types';

const TTL = 300;

const r = new Hono<AppEnv>();

/** GET /case-studies: this site's published case studies, in its Mappings order; featured from Mappings */
r.get('/', async (c) => {
  const site = c.get('site');
  const data = await cached(siteCacheKey(site.id, 'case-studies'), TTL, () => caseStudyList(site.id));
  return c.json({ success: true, data });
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
