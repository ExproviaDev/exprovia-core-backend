import { Hono } from 'hono';
import { and, asc, eq } from 'drizzle-orm';
import { db } from '../../config/db';
import { contentSiteMappings as m, services } from '../../db/schema';
import { notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { slugParam } from '../../validators/common.validator';
import { cached, siteCacheKey } from '../../services/cache.service';
import { categoryShownOn, notOnThisSite } from '../../services/siteAccess.service';
import {
  buildServicePage,
  loadService,
  proofCaseStudyShown,
  toJson,
} from '../../services/servicePage.service';
import type { AppEnv } from '../../types';

const TTL = 300;

/** A page is published when the service and its page are both published */
const published = and(eq(services.status, 'published'), eq(services.pagePublished, true));

/** …and live on this site when the site shows the service and its main service is not limited to other sites */
const livePage = (siteId: string) =>
  and(
    published,
    eq(m.siteId, siteId),
    eq(m.entityType, 'SERVICE'),
    categoryShownOn(siteId, services.categoryId),
  );

const r = new Hono<AppEnv>();

// GET /public/service-pages — the page index (website: static params and sitemap)
r.get('/', async (c) => {
  const site = c.get('site');
  const data = await cached(siteCacheKey(site.id, 'service-pages'), TTL, async () => {
    const rows = await db
      .select({ slug: services.slug, name: services.title, updatedAt: services.updatedAt })
      .from(services)
      .innerJoin(m, eq(m.entityId, services.id))
      .where(livePage(site.id))
      .orderBy(asc(m.displayOrder), asc(services.title));
    return rows.map((row) => ({ ...row, updatedAt: row.updatedAt.toISOString() }));
  });
  return c.json({ success: true, data });
});

// GET /public/service-pages/:slug — the whole page in the website's servicePage.schema.ts shape.
// 404: no such published page. 403: it is published, but this site does not show it.
r.get('/:slug', validate('param', slugParam), async (c) => {
  const site = c.get('site');
  const { slug } = c.req.valid('param');
  const data = await cached(siteCacheKey(site.id, 'service-page', slug), TTL, async () => {
    const [row] = await db
      .select({ id: services.id })
      .from(services)
      .innerJoin(m, eq(m.entityId, services.id))
      .where(and(livePage(site.id), eq(services.slug, slug)))
      .limit(1);
    if (!row) {
      const [elsewhere] = await db
        .select({ id: services.id })
        .from(services)
        .where(and(published, eq(services.slug, slug)))
        .limit(1);
      throw elsewhere ? notOnThisSite('This service page') : notFound('Service page');
    }
    const full = await loadService(row.id);
    if (!full) throw notFound('Service page');
    return toJson(buildServicePage(full, { caseStudyShown: await proofCaseStudyShown(full, site.id) }));
  });
  return c.json({ success: true, data });
});

export default r;
