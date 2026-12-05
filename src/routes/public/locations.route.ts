import { Hono } from 'hono';
import { and, asc, eq } from 'drizzle-orm';
import { db } from '../../config/db';
import { contentSiteMappings as m, locationPages, services } from '../../db/schema';
import { notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { slugParam } from '../../validators/common.validator';
import { cached, siteCacheKey } from '../../services/cache.service';
import type { AppEnv } from '../../types';

const TTL = 300;

const r = new Hono<AppEnv>();

// GET /public/locations — slug list only (the frontend's generateStaticParams + sitemap)
r.get('/', async (c) => {
  const site = c.get('site');
  const data = await cached(siteCacheKey(site.id, 'locations'), TTL, () =>
    db
      .select({
        fullSlug: locationPages.fullSlug,
        cityName: locationPages.cityName,
        countryCode: locationPages.countryCode,
        serviceSlug: services.slug,
        updatedAt: locationPages.updatedAt,
      })
      .from(m)
      .innerJoin(locationPages, eq(locationPages.id, m.entityId))
      .innerJoin(services, eq(services.id, locationPages.serviceId))
      .where(and(eq(m.siteId, site.id), eq(m.entityType, 'LOCATION')))
      .orderBy(asc(m.displayOrder), asc(locationPages.fullSlug)),
  );
  return c.json({ success: true, data });
});

// GET /public/locations/:slug — contract 7.C. No SEO of its own → built from the service's.
r.get('/:slug', validate('param', slugParam), async (c) => {
  const site = c.get('site');
  const { slug } = c.req.valid('param');
  const data = await cached(siteCacheKey(site.id, 'location', slug), TTL, async () => {
    const [row] = await db
      .select({ loc: locationPages, serviceDescription: services.metaDescription })
      .from(locationPages)
      .innerJoin(
        m,
        and(eq(m.entityId, locationPages.id), eq(m.entityType, 'LOCATION'), eq(m.siteId, site.id)),
      )
      .innerJoin(services, eq(services.id, locationPages.serviceId))
      .where(eq(locationPages.fullSlug, slug))
      .limit(1);
    if (!row) throw notFound('Location page');
    const { loc, serviceDescription } = row;
    return {
      fullSlug: loc.fullSlug,
      cityName: loc.cityName,
      countryCode: loc.countryCode,
      localizedTitle: loc.localizedTitle,
      localizedContentHtml: loc.localizedContentHtml,
      seoMetadata: loc.seoMetadata ?? {
        metaTitle: `${loc.localizedTitle} | Exprovia`,
        metaDescription: serviceDescription,
      },
      schemaJson: loc.schemaJson,
    };
  });
  return c.json({ success: true, data });
});

export default r;
