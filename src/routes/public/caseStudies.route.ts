import { Hono } from 'hono';
import { and, asc, eq } from 'drizzle-orm';
import { db } from '../../config/db';
import { caseStudies, contentSiteMappings as m } from '../../db/schema';
import { notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { slugParam } from '../../validators/common.validator';
import { cached, siteCacheKey } from '../../services/cache.service';
import type { AppEnv } from '../../types';

const TTL = 300;

const r = new Hono<AppEnv>();

// GET /public/case-studies — contract 7.D
r.get('/', async (c) => {
  const site = c.get('site');
  const data = await cached(siteCacheKey(site.id, 'case-studies'), TTL, () =>
    db
      .select({
        id: caseStudies.id,
        slug: caseStudies.slug,
        clientName: caseStudies.clientName,
        title: caseStudies.title,
        summary: caseStudies.summary,
        metrics: caseStudies.metrics,
      })
      .from(m)
      .innerJoin(caseStudies, eq(caseStudies.id, m.entityId))
      .where(and(eq(m.siteId, site.id), eq(m.entityType, 'CASE_STUDY')))
      .orderBy(asc(m.displayOrder), asc(caseStudies.title)),
  );
  return c.json({ success: true, data });
});

// GET /public/case-studies/:slug — the list fields + fullContentHtml, coverImage, seoMetadata
r.get('/:slug', validate('param', slugParam), async (c) => {
  const site = c.get('site');
  const { slug } = c.req.valid('param');
  const data = await cached(siteCacheKey(site.id, 'case-study', slug), TTL, async () => {
    const [row] = await db
      .select({ cs: caseStudies })
      .from(caseStudies)
      .innerJoin(
        m,
        and(eq(m.entityId, caseStudies.id), eq(m.entityType, 'CASE_STUDY'), eq(m.siteId, site.id)),
      )
      .where(eq(caseStudies.slug, slug))
      .limit(1);
    if (!row) throw notFound('Case study');
    const { createdAt, updatedAt, ...cs } = row.cs;
    return cs;
  });
  return c.json({ success: true, data });
});

export default r;
