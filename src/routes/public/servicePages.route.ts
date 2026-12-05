import { Hono } from 'hono';
import { and, asc, eq } from 'drizzle-orm';
import { db } from '../../config/db';
import { contentSiteMappings as m, services } from '../../db/schema';
import { notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { slugParam } from '../../validators/common.validator';
import { cached, siteCacheKey } from '../../services/cache.service';
import { buildServicePage, loadService, toJson } from '../../services/servicePage.service';
import type { AppEnv } from '../../types';

const TTL = 300;

/** A page is live on this site when the service is published, its page is published and the site shows it */
const livePage = (siteId: string) =>
  and(
    eq(services.status, 'published'),
    eq(services.pagePublished, true),
    eq(m.siteId, siteId),
    eq(m.entityType, 'SERVICE'),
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

// GET /public/service-pages/:slug — the whole page in the website's servicePage.schema.ts shape. Not live → 404.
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
    const full = row && (await loadService(row.id));
    if (!full) throw notFound('Service page');
    return toJson(buildServicePage(full));
  });
  return c.json({ success: true, data });
});

export default r;
