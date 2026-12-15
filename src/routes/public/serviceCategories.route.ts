import { Hono } from 'hono';
import { and, asc, eq } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { db } from '../../config/db';
import { contentSiteMappings as m, serviceCategories as cat, services } from '../../db/schema';
import { notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { slugParam } from '../../validators/common.validator';
import { cached, siteCacheKey } from '../../services/cache.service';
import { notOnThisSite } from '../../services/siteAccess.service';
import type { AppEnv } from '../../types';

const TTL = 300;

/** The main service's own row for this site (Mappings → Main services): its order and featured flag */
const cm = alias(m, 'cm');
const onSite = (siteId: string) =>
  and(eq(cm.entityId, cat.id), eq(cm.entityType, 'SERVICE_CATEGORY'), eq(cm.siteId, siteId));
/** A service card of this site */
const svcOnSite = (siteId: string) =>
  and(eq(m.entityId, services.id), eq(m.entityType, 'SERVICE'), eq(m.siteId, siteId));
const live = and(eq(cat.status, 'published'), eq(services.status, 'published'));
/**
 * The services of a main service, in this site's order (Mappings → Services, the m join);
 * its place in the category and the title only break a tie.
 */
const serviceOrder = [
  asc(m.displayOrder),
  asc(services.categoryPosition),
  asc(services.title),
  asc(services.id),
];

export const categoryListQuery = z.object({
  /** true: only the featured main services (the home page) */
  featured: z.enum(['true', 'false']).optional(),
});

const r = new Hono<AppEnv>();

/**
 * GET /public/service-categories — the main services this site shows, with their service cards, in the
 * site's order (Mappings → Main services). ?featured=true → only the featured ones, for the home page.
 * Only published main services and services that this site shows; a main service with none is left out.
 * The website decides the card link: pagePublished → /services/<slug>, otherwise its contact form.
 */
r.get('/', validate('query', categoryListQuery), async (c) => {
  const site = c.get('site');
  const featured = c.req.valid('query').featured === 'true';
  const key = siteCacheKey(site.id, featured ? 'service-categories-featured' : 'service-categories');
  const data = await cached(key, TTL, async () => {
    const rows = await db
      .select({
        category: {
          slug: cat.slug,
          name: cat.name,
          tagline: cat.tagline,
          description: cat.description,
          cardDescription: cat.cardDescription,
          tags: cat.tags,
          icon: cat.icon,
          color: cat.color,
          imageUrl: cat.imageUrl,
          isFeatured: cm.isFeatured,
        },
        service: {
          slug: services.slug,
          title: services.title,
          shortDescription: services.shortDescription,
          icon: services.iconName,
          cardPoints: services.cardPoints,
          pagePublished: services.pagePublished,
          isFeatured: m.isFeatured,
        },
      })
      .from(services)
      .innerJoin(cat, eq(cat.id, services.categoryId))
      .innerJoin(cm, onSite(site.id))
      .innerJoin(m, svcOnSite(site.id))
      .where(featured ? and(live, eq(cm.isFeatured, true)) : live)
      .orderBy(asc(cm.displayOrder), asc(cat.position), asc(cat.slug), ...serviceOrder);

    // rows come sorted by category, so a category's services follow each other
    type Row = (typeof rows)[number];
    const out: (Row['category'] & { services: Row['service'][] })[] = [];
    for (const row of rows) {
      const last = out.at(-1);
      if (last?.slug === row.category.slug) last.services.push(row.service);
      else out.push({ ...row.category, services: [row.service] });
    }
    return out;
  });
  return c.json({ success: true, data });
});

/**
 * GET /public/service-categories/menu — only what the mega menu needs: every main service this site shows
 * (featured or not) with its sub-services' names, plus the slugs for the links. Same rules and order as above.
 * Links: a sub-service with hasPage → /services/<slug>, otherwise /services#<category slug>.
 */
r.get('/menu', async (c) => {
  const site = c.get('site');
  const data = await cached(siteCacheKey(site.id, 'service-menu'), TTL, async () => {
    const rows = await db
      .select({
        category: { name: cat.name, slug: cat.slug },
        service: { name: services.title, slug: services.slug, hasPage: services.pagePublished },
      })
      .from(services)
      .innerJoin(cat, eq(cat.id, services.categoryId))
      .innerJoin(cm, onSite(site.id))
      .innerJoin(m, svcOnSite(site.id))
      .where(live)
      .orderBy(asc(cm.displayOrder), asc(cat.position), asc(cat.slug), ...serviceOrder);

    type Row = (typeof rows)[number];
    const out: (Row['category'] & { services: Row['service'][] })[] = [];
    for (const row of rows) {
      const last = out.at(-1);
      if (last?.slug === row.category.slug) last.services.push(row.service);
      else out.push({ ...row.category, services: [row.service] });
    }
    return out;
  });
  return c.json({ success: true, data });
});

/**
 * GET /public/service-categories/:slug — one main service with its services that this site shows (may be []).
 * 404: no such published main service. 403: it exists but this website does not show it.
 */
r.get('/:slug', validate('param', slugParam), async (c) => {
  const site = c.get('site');
  const { slug } = c.req.valid('param');
  const data = await cached(siteCacheKey(site.id, 'service-category', slug), TTL, async () => {
    const [row] = await db
      .select({
        id: cat.id,
        slug: cat.slug,
        name: cat.name,
        tagline: cat.tagline,
        description: cat.description,
        cardDescription: cat.cardDescription,
        tags: cat.tags,
        icon: cat.icon,
        color: cat.color,
        imageUrl: cat.imageUrl,
        isFeatured: cm.isFeatured,
      })
      .from(cat)
      .leftJoin(cm, onSite(site.id))
      .where(and(eq(cat.slug, slug), eq(cat.status, 'published')))
      .limit(1);
    if (!row) throw notFound('Main service');
    if (row.isFeatured === null) throw notOnThisSite('This main service');
    const list = await db
      .select({
        slug: services.slug,
        title: services.title,
        shortDescription: services.shortDescription,
        icon: services.iconName,
        cardPoints: services.cardPoints,
        pagePublished: services.pagePublished,
        isFeatured: m.isFeatured,
      })
      .from(services)
      .innerJoin(m, svcOnSite(site.id))
      .where(and(eq(services.categoryId, row.id), eq(services.status, 'published')))
      .orderBy(...serviceOrder);
    const { id: _id, ...category } = row;
    return { ...category, services: list };
  });
  return c.json({ success: true, data });
});

export default r;
