import { Hono } from 'hono';
import { and, asc, count, eq, exists, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '../../config/db';
import { contentSiteMappings as m, serviceCategories as cat, services } from '../../db/schema';
import { encodeCursor } from '../../lib/cursor';
import { notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { slugParam } from '../../validators/common.validator';
import {
  categoryListQuery,
  categoryPageQuery,
  categoryServicesQuery,
  type CategoryCursor,
  type ServiceCursor,
} from '../../validators/service.validator';
import { cached, siteCacheKey } from '../../services/cache.service';
import { loadOverview, overviewDetails } from '../../services/categoryOverview.service';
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

/**
 * One page of the category list, after the cursor: each main service with how many live services it has
 * and the first SERVICE_PREVIEW of them. Only published main services with at least one live service here,
 * in the site's order (Mappings → order, then position, then slug).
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
 * A page at a time: 12 unless ?limit=, the next with &cursor=<meta.nextCursor>. Each has serviceCount and
 * only its first SERVICE_PREVIEW services (the rest: GET /:slug/services).
 */
r.get('/', validate('query', categoryListQuery), async (c) => {
  const site = c.get('site');
  const { featured, limit, cursor } = c.req.valid('query');
  const only = featured === 'true';
  const key = siteCacheKey(
    site.id,
    only ? 'service-categories-featured' : 'service-categories',
    String(limit),
    c.req.query('cursor') ?? 'first',
  );
  const { items, nextCursor } = await cached(key, TTL, () => categoryPage(site.id, only, limit, cursor));
  return c.json({ success: true, data: items, meta: { nextCursor, hasMore: nextCursor !== null } });
});

/**
 * GET /public/service-categories/menu — the small index of every main service this site shows (featured or
 * not): its short fields (no card texts) and its sub-services' names, plus the slugs for the links. Same rules
 * and order as above. For the mega menu, the service finder, the other categories and the breadcrumbs.
 * Links: a sub-service with hasPage → /services/<slug>, otherwise /services#<category slug>.
 */
r.get('/menu', async (c) => {
  const site = c.get('site');
  const data = await cached(siteCacheKey(site.id, 'service-menu'), TTL, async () => {
    const rows = await db
      .select({
        category: {
          name: cat.name,
          slug: cat.slug,
          tagline: cat.tagline,
          description: cat.description,
          tags: cat.tags,
          icon: cat.icon,
          color: cat.color,
          imageUrl: cat.imageUrl,
        },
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

/** One published main service that this site shows: 404 when there is none, 403 when not on this site */
async function findCategory(siteId: string, slug: string) {
  const [row] = await db
    .select({ id: cat.id, category: categoryCols })
    .from(cat)
    .leftJoin(cm, onSite(siteId))
    .where(and(eq(cat.slug, slug), eq(cat.status, 'published')))
    .limit(1);
  if (!row) throw notFound('Main service');
  if (row.category.isFeatured === null) throw notOnThisSite('This main service');
  return row;
}

/**
 * One page of the live services of one main service on this site, in its order, after the cursor;
 * nextCursor = where the next one starts (null on the last).
 */
async function servicesOf(siteId: string, categoryId: string, limit: number, cursor?: ServiceCursor) {
  const after = cursor
    ? sql`(${m.displayOrder}, ${services.categoryPosition}, ${services.title}, ${services.id}) > (${cursor.order}, ${cursor.position}, ${cursor.title}, ${cursor.id}::uuid)`
    : undefined;
  const all = await db
    .select({ id: services.id, order: m.displayOrder, position: services.categoryPosition, card: cardCols })
    .from(services)
    .innerJoin(m, svcOnSite(siteId))
    .where(and(eq(services.categoryId, categoryId), eq(services.status, 'published'), after))
    .orderBy(...serviceOrder)
    .limit(limit + 1);
  const rows = all.slice(0, limit);
  const last = rows.at(-1);
  const nextCursor =
    all.length > limit && last ? encodeCursor([last.order, last.position, last.card.title, last.id]) : null;
  return { cards: rows.map((x) => x.card), nextCursor };
}

/** How many live services one main service has on this site */
async function countServices(siteId: string, categoryId: string) {
  const [row] = await db
    .select({ n: count() })
    .from(services)
    .innerJoin(m, svcOnSite(siteId))
    .where(and(eq(services.categoryId, categoryId), eq(services.status, 'published')));
  return Number(row?.n ?? 0);
}

/**
 * GET /public/service-categories/:slug — one main service with its services that this site shows (may be []),
 * serviceCount, and details: its page's Overview (null when it has none). Only the first page of its
 * services: 12 unless ?limit= (meta.nextCursor: the next one, from /:slug/services).
 * 404: no such published main service. 403: it exists but this website does not show it.
 */
r.get('/:slug', validate('param', slugParam), validate('query', categoryPageQuery), async (c) => {
  const site = c.get('site');
  const { slug } = c.req.valid('param');
  const { limit } = c.req.valid('query');
  const key = siteCacheKey(site.id, 'service-category', slug, String(limit));
  const { data, nextCursor } = await cached(key, TTL, async () => {
    const { id, category } = await findCategory(site.id, slug);
    const [{ cards, nextCursor }, serviceCount, overview] = await Promise.all([
      servicesOf(site.id, id, limit),
      countServices(site.id, id),
      loadOverview(id),
    ]);
    const details = overviewDetails(overview);
    return { data: { ...category, details, serviceCount, services: cards }, nextCursor };
  });
  return c.json({ success: true, data, meta: { nextCursor, hasMore: nextCursor !== null } });
});

/**
 * GET /public/service-categories/:slug/services — one page of its services (12 unless ?limit=), the next with
 * &cursor=<meta.nextCursor>. The same cards and order as /:slug. 404 / 403 as /:slug.
 */
r.get(
  '/:slug/services',
  validate('param', slugParam),
  validate('query', categoryServicesQuery),
  async (c) => {
    const site = c.get('site');
    const { slug } = c.req.valid('param');
    const { limit, cursor } = c.req.valid('query');
    const key = siteCacheKey(
      site.id,
      'service-category',
      slug,
      'services',
      String(limit),
      c.req.query('cursor') ?? 'first',
    );
    const { cards, nextCursor } = await cached(key, TTL, async () => {
      const { id } = await findCategory(site.id, slug);
      return servicesOf(site.id, id, limit, cursor);
    });
    return c.json({ success: true, data: cards, meta: { nextCursor, hasMore: nextCursor !== null } });
  },
);

export default r;
