import { Hono } from 'hono';
import { and, asc, eq, exists, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '../../config/db';
import { contentSiteMappings as m, serviceCategories as cat, services } from '../../db/schema';
import { encodeCursor } from '../../lib/cursor';
import { notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { slugParam } from '../../validators/common.validator';
import { categoryListQuery, type CategoryCursor } from '../../validators/service.validator';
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

export { categoryListQuery };

/** A page of the category list shows the first few services of each, as on /services */
export const SERVICE_PREVIEW = 4;

/** A main service's fields on the website (its featured flag is this site's) */
const categoryCols = {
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
};
/** A service card's fields on the website */
const cardCols = {
  slug: services.slug,
  title: services.title,
  shortDescription: services.shortDescription,
  icon: services.iconName,
  cardPoints: services.cardPoints,
  pagePublished: services.pagePublished,
  isFeatured: m.isFeatured,
};
const serviceOrder = [asc(services.categoryPosition), asc(services.title), asc(services.id)];

/** Every published main service on this site with its live services, each with all of them (no paging) */
async function everyCategory(siteId: string, featured: boolean) {
  const rows = await db
    .select({ category: categoryCols, service: cardCols })
    .from(services)
    .innerJoin(cat, eq(cat.id, services.categoryId))
    .innerJoin(cm, onSite(siteId))
    .innerJoin(m, svcOnSite(siteId))
    .where(featured ? and(live, eq(cm.isFeatured, true)) : live)
    .orderBy(asc(cm.displayOrder), asc(cat.position), asc(cat.slug), ...serviceOrder);

  // rows come sorted by category, so a category's services follow each other
  type Row = (typeof rows)[number];
  const out: (Row['category'] & { serviceCount: number; services: Row['service'][] })[] = [];
  for (const row of rows) {
    const last = out.at(-1);
    if (last?.slug === row.category.slug) last.services.push(row.service);
    else out.push({ ...row.category, serviceCount: 0, services: [row.service] });
  }
  for (const c of out) c.serviceCount = c.services.length;
  return { items: out, nextCursor: null as string | null };
}

/**
 * One page of the category list, after the cursor: each main service with how many live services it has
 * and the first SERVICE_PREVIEW of them. Same rules and order as everyCategory.
 */
async function categoryPage(siteId: string, featured: boolean, limit: number, cursor?: CategoryCursor) {
  const hasLiveService = exists(
    db
      .select({ one: sql`1` })
      .from(services)
      .innerJoin(m, svcOnSite(siteId))
      .where(and(eq(services.categoryId, cat.id), eq(services.status, 'published'))),
  );
  const after = cursor
    ? sql`(${cm.displayOrder}, ${cat.position}, ${cat.slug}) > (${cursor.order}, ${cursor.position}, ${cursor.slug})`
    : undefined;
  const all = await db
    .select({ id: cat.id, order: cm.displayOrder, position: cat.position, category: categoryCols })
    .from(cat)
    .innerJoin(cm, onSite(siteId))
    .where(
      and(eq(cat.status, 'published'), featured ? eq(cm.isFeatured, true) : undefined, hasLiveService, after),
    )
    .orderBy(asc(cm.displayOrder), asc(cat.position), asc(cat.slug))
    .limit(limit + 1);
  const rows = all.slice(0, limit);
  const last = rows.at(-1);
  const nextCursor =
    all.length > limit && last ? encodeCursor([last.order, last.position, last.category.slug]) : null;
  if (!rows.length) return { items: [], nextCursor };

  const cards = await db
    .select({ categoryId: services.categoryId, card: cardCols })
    .from(services)
    .innerJoin(m, svcOnSite(siteId))
    .where(
      and(
        inArray(
          services.categoryId,
          rows.map((x) => x.id),
        ),
        eq(services.status, 'published'),
      ),
    )
    .orderBy(...serviceOrder);
  const items = rows.map(({ id, category }) => {
    const mine = cards.filter((x) => x.categoryId === id).map((x) => x.card);
    return { ...category, serviceCount: mine.length, services: mine.slice(0, SERVICE_PREVIEW) };
  });
  return { items, nextCursor };
}

const r = new Hono<AppEnv>();

/**
 * GET /public/service-categories — the main services this site shows, with their service cards, in the
 * site's order (Mappings → Main services). ?featured=true → only the featured ones, for the home page.
 * Only published main services and services that this site shows; a main service with none is left out.
 * The website decides the card link: pagePublished → /services/<slug>, otherwise its contact form.
 * Each has serviceCount. ?limit= gives a page at a time (the next: &cursor=<meta.nextCursor>), each with
 * only its first SERVICE_PREVIEW services; without it, every main service with every service, as before.
 */
r.get('/', validate('query', categoryListQuery), async (c) => {
  const site = c.get('site');
  const { featured, limit, cursor } = c.req.valid('query');
  const only = featured === 'true';
  const key = siteCacheKey(
    site.id,
    only ? 'service-categories-featured' : 'service-categories',
    limit ? String(limit) : 'all',
    c.req.query('cursor') ?? 'first',
  );
  const { items, nextCursor } = await cached(key, TTL, () =>
    limit ? categoryPage(site.id, only, limit, cursor) : everyCategory(site.id, only),
  );
  return c.json({ success: true, data: items, meta: { nextCursor, hasMore: nextCursor !== null } });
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
      .orderBy(
        asc(cm.displayOrder),
        asc(cat.position),
        asc(cat.slug),
        asc(services.categoryPosition),
        asc(services.title),
      );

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
      .orderBy(asc(services.categoryPosition), asc(services.title));
    const { id: _id, ...category } = row;
    return { ...category, services: list };
  });
  return c.json({ success: true, data });
});

export default r;
