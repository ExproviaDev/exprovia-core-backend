import { Hono } from 'hono';
import { and, asc, eq, sql } from 'drizzle-orm';
import { db } from '../../config/db';
import { contentSiteMappings as m, serviceCategories as cat, services } from '../../db/schema';
import { notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { slugParam } from '../../validators/common.validator';
import { cached, siteCacheKey } from '../../services/cache.service';
import { categoryShownOn, notOnThisSite } from '../../services/siteAccess.service';
import type { AppEnv } from '../../types';

const TTL = 300;

const r = new Hono<AppEnv>();

/**
 * GET /public/service-categories — the 6 main services with their service cards.
 * For the home cards, the /services blocks and the footer (the mega menu has its own, smaller /menu).
 * Only published categories and services that this site shows; a category with none of them is left out,
 * and so is a category limited to other sites (Main services → Websites).
 * The website decides the card link: pagePublished → /services/<slug>, otherwise its contact form.
 */
r.get('/', async (c) => {
  const site = c.get('site');
  const data = await cached(siteCacheKey(site.id, 'service-categories'), TTL, async () => {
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
      .innerJoin(m, and(eq(m.entityId, services.id), eq(m.entityType, 'SERVICE'), eq(m.siteId, site.id)))
      .where(
        and(eq(cat.status, 'published'), eq(services.status, 'published'), categoryShownOn(site.id, cat.id)),
      )
      .orderBy(asc(cat.position), asc(cat.slug), asc(services.categoryPosition), asc(services.title));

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
 * GET /public/service-categories/menu — only what the mega menu needs: each main service's
 * name and its sub-services' names, plus the slugs for the links. Same rules and order as above.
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
      .innerJoin(m, and(eq(m.entityId, services.id), eq(m.entityType, 'SERVICE'), eq(m.siteId, site.id)))
      .where(
        and(eq(cat.status, 'published'), eq(services.status, 'published'), categoryShownOn(site.id, cat.id)),
      )
      .orderBy(asc(cat.position), asc(cat.slug), asc(services.categoryPosition), asc(services.title));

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
 * 404: no such published main service. 403: it exists but is limited to other websites.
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
        shown: sql<boolean>`${categoryShownOn(site.id, cat.id)}`,
      })
      .from(cat)
      .where(and(eq(cat.slug, slug), eq(cat.status, 'published')))
      .limit(1);
    if (!row) throw notFound('Main service');
    if (!row.shown) throw notOnThisSite('This main service');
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
      .innerJoin(m, and(eq(m.entityId, services.id), eq(m.entityType, 'SERVICE'), eq(m.siteId, site.id)))
      .where(and(eq(services.categoryId, row.id), eq(services.status, 'published')))
      .orderBy(asc(services.categoryPosition), asc(services.title));
    const { id: _id, shown: _shown, ...category } = row;
    return { ...category, services: list };
  });
  return c.json({ success: true, data });
});

export default r;
