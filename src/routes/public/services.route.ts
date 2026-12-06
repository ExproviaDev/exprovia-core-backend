import { Hono } from 'hono';
import { and, asc, eq } from 'drizzle-orm';
import { db } from '../../config/db';
import { contentSiteMappings as m, locationPages, services } from '../../db/schema';
import { notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { slugParam } from '../../validators/common.validator';
import { cached, siteCacheKey } from '../../services/cache.service';
import { categoryShownOn, notOnThisSite } from '../../services/siteAccess.service';
import type { AppEnv } from '../../types';

const TTL = 300;

const r = new Hono<AppEnv>();

// GET /public/services — contract 7.B: only the published services mapped to this site, in its order
r.get('/', async (c) => {
  const site = c.get('site');
  const data = await cached(siteCacheKey(site.id, 'services'), TTL, () =>
    db
      .select({
        id: services.id,
        slug: services.slug,
        title: services.title,
        shortDescription: services.shortDescription,
        iconName: services.iconName,
        isFeatured: m.isFeatured,
        displayOrder: m.displayOrder,
      })
      .from(m)
      .innerJoin(services, eq(services.id, m.entityId))
      .where(
        and(
          eq(m.siteId, site.id),
          eq(m.entityType, 'SERVICE'),
          eq(services.status, 'published'),
          categoryShownOn(site.id, services.categoryId),
        ),
      )
      .orderBy(asc(m.displayOrder), asc(services.title)),
  );
  return c.json({ success: true, data });
});

// GET /public/services/:slug — the card + the city pages this site shows.
// 404: no such published service. 403: it exists, but this site does not show it (not mapped, or its main service is limited to other sites).
r.get('/:slug', validate('param', slugParam), async (c) => {
  const site = c.get('site');
  const { slug } = c.req.valid('param');
  const data = await cached(siteCacheKey(site.id, 'service', slug), TTL, async () => {
    const [row] = await db
      .select({
        svc: {
          id: services.id,
          slug: services.slug,
          title: services.title,
          shortDescription: services.shortDescription,
          iconName: services.iconName,
          cardPoints: services.cardPoints,
          pagePublished: services.pagePublished,
          metaTitle: services.metaTitle,
          metaDescription: services.metaDescription,
        },
        isFeatured: m.isFeatured,
        displayOrder: m.displayOrder,
      })
      .from(services)
      .innerJoin(m, and(eq(m.entityId, services.id), eq(m.entityType, 'SERVICE'), eq(m.siteId, site.id)))
      .where(
        and(
          eq(services.slug, slug),
          eq(services.status, 'published'),
          categoryShownOn(site.id, services.categoryId),
        ),
      )
      .limit(1);
    if (!row) {
      const [elsewhere] = await db
        .select({ id: services.id })
        .from(services)
        .where(and(eq(services.slug, slug), eq(services.status, 'published')))
        .limit(1);
      throw elsewhere ? notOnThisSite('This service') : notFound('Service');
    }
    const locations = await db
      .select({
        fullSlug: locationPages.fullSlug,
        cityName: locationPages.cityName,
        countryCode: locationPages.countryCode,
      })
      .from(locationPages)
      .innerJoin(
        m,
        and(eq(m.entityId, locationPages.id), eq(m.entityType, 'LOCATION'), eq(m.siteId, site.id)),
      )
      .where(eq(locationPages.serviceId, row.svc.id))
      .orderBy(asc(m.displayOrder), asc(locationPages.fullSlug));
    // the card and its SEO; the full page is /public/service-pages/:slug
    return { ...row.svc, isFeatured: row.isFeatured, displayOrder: row.displayOrder, locations };
  });
  return c.json({ success: true, data });
});

export default r;
