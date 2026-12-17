import { and, asc, count, desc, eq, exists, ilike, or, sql, type SQL } from 'drizzle-orm';
import { db } from '../config/db';
import {
  contentSiteMappings as m,
  workCategories,
  workIntegrations,
  workItemCategories,
  workItemIntegrations,
  workItems,
  workItemTechnologies,
  workProjectFeatures,
  workTechnologies,
  WORK_FEATURED_LIMIT,
} from '../db/schema';
import { encodeCursor } from '../lib/cursor';
import { likePattern } from '../lib/pagination';
import { builtWithLine, card, cardLists, domainOf, workCards } from './workPage.service';

/*
 * The /work page of a website, done on the server: search, filters, sort and pages. The website only sends
 * what the visitor picked and shows what comes back.
 *   GET /work/cards   — 12 cards a page (newest or A–Z), after ?cursor=
 *   GET /work/filters — what the filters offer, each with how many of the site's live projects have it
 */

export const WORK_SORTS = ['newest', 'az'] as const;
export type WorkSort = (typeof WORK_SORTS)[number];

/** The sort key of the last card of a page: newest = (created_at, id), A–Z = (lower(title), id) */
export type WorkCursor =
  { sort: 'newest'; createdAt: string; id: string } | { sort: 'az'; title: string; id: string };

export type WorkCardsQuery = {
  q?: string;
  industry?: string;
  platform?: string;
  plugin?: string;
  sort: WorkSort;
  limit: number;
  cursor?: WorkCursor;
};

const createdKey = sql<string>`${workItems.createdAt}::text`;
const titleKey = sql<string>`lower(${workItems.title})`;

/** Live here: published and on this site (Mappings → Work) */
const liveOn = (siteId: string) =>
  and(
    eq(workItems.status, 'published'),
    exists(
      db
        .select({ one: sql`1` })
        .from(m)
        .where(and(eq(m.siteId, siteId), eq(m.entityType, 'WORK'), eq(m.entityId, workItems.id))),
    ),
  );

/** An industry of the project (a published one) whose slug or name matches */
const hasIndustry = (match: SQL) =>
  exists(
    db
      .select({ one: sql`1` })
      .from(workItemCategories)
      .innerJoin(workCategories, eq(workCategories.id, workItemCategories.categoryId))
      .where(and(eq(workItemCategories.workId, workItems.id), eq(workCategories.status, 'published'), match)),
  );

/** A technology of the project (Platforms & stack: a platform or a tool it is built with) */
const hasTech = (match: SQL) =>
  exists(
    db
      .select({ one: sql`1` })
      .from(workItemTechnologies)
      .innerJoin(workTechnologies, eq(workTechnologies.id, workItemTechnologies.technologyId))
      .where(and(eq(workItemTechnologies.workId, workItems.id), match)),
  );

/** A plugin of the project (Plugins tab) */
const hasPlugin = (match: SQL) =>
  exists(
    db
      .select({ one: sql`1` })
      .from(workItemIntegrations)
      .innerJoin(workIntegrations, eq(workIntegrations.id, workItemIntegrations.integrationId))
      .where(and(eq(workItemIntegrations.workId, workItems.id), match)),
  );

/** ?q=: the name, its lines, an industry, a feature, a platform or tool, or a plugin */
function searchFor(q: string) {
  const like = likePattern(q);
  return or(
    ilike(workItems.title, like),
    ilike(workItems.tagline, like),
    ilike(workItems.summary, like),
    hasIndustry(ilike(workCategories.name, like)),
    hasTech(ilike(workTechnologies.name, like)),
    hasPlugin(ilike(workIntegrations.name, like)),
    exists(
      db
        .select({ one: sql`1` })
        .from(workProjectFeatures)
        .where(and(eq(workProjectFeatures.workId, workItems.id), ilike(workProjectFeatures.name, like))),
    ),
  )!;
}

/** One card of the /work grid: only what it shows */
function slimCard(c: ReturnType<typeof card>) {
  return {
    slug: c.slug,
    // link the card to /work/<slug> only when true; otherwise show it without "View Details"
    hasPage: c.hasPage,
    title: c.title,
    // as written in the Listing card tab, or "Built with AWS, Next.js and React, featuring …"
    summary: c.summary ?? builtWithLine(c),
    featuredImage: c.screenshot ? { src: c.screenshot.src, alt: c.screenshot.alt } : null,
    industries: c.industries,
    // the Platforms & stack tab: its platforms, then the tools it is built with
    platforms: [...c.platforms, ...c.builtWith].filter(
      (x, i, all) => all.findIndex((y) => y.slug === x.slug) === i,
    ),
    plugins: c.integrations,
    liveSite: c.liveUrl ? { url: c.liveUrl, domain: domainOf(c.liveUrl) } : null,
  };
}

export type WorkListCard = ReturnType<typeof slimCard>;

/** GET /work/cards: one page of cards, the filters and search applied, and how many match in all */
export async function workCardPage(siteId: string, query: WorkCardsQuery) {
  const conds: SQL[] = [liveOn(siteId)!];
  if (query.industry) conds.push(hasIndustry(eq(workCategories.slug, query.industry)));
  if (query.platform) conds.push(hasTech(eq(workTechnologies.slug, query.platform)));
  if (query.plugin) conds.push(hasPlugin(eq(workIntegrations.slug, query.plugin)));
  if (query.q) conds.push(searchFor(query.q));
  const where = and(...conds);

  const c = query.cursor;
  const after =
    c?.sort === 'newest'
      ? sql`(${workItems.createdAt}, ${workItems.id}) < (${c.createdAt}::timestamptz, ${c.id}::uuid)`
      : c?.sort === 'az'
        ? sql`(${titleKey}, ${workItems.id}) > (${c.title}, ${c.id}::uuid)`
        : undefined;
  const orderBy =
    query.sort === 'newest'
      ? [desc(workItems.createdAt), desc(workItems.id)]
      : [asc(titleKey), asc(workItems.id)];

  const [rows, [total]] = await Promise.all([
    db
      .select({ w: workItems, createdKey, titleKey })
      .from(workItems)
      .where(and(where, after))
      .orderBy(...orderBy)
      .limit(query.limit + 1),
    db.select({ total: count() }).from(workItems).where(where),
  ]);

  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  const nextCursor =
    rows.length > query.limit && last
      ? encodeCursor(
          query.sort === 'newest' ? ['newest', last.createdKey, last.w.id] : ['az', last.titleKey, last.w.id],
        )
      : null;
  const lists = await cardLists(page.map((r) => r.w.id));
  return {
    items: page.map((r) => slimCard(card(r.w, false, lists))),
    total: Number(total?.total ?? 0),
    nextCursor,
  };
}

/**
 * GET /work/featured: the home page's projects. The live projects featured for this site in Mappings → Work,
 * in its order, at most WORK_FEATURED_LIMIT (Mappings refuses more). The same card as /work/cards.
 */
export async function workFeatured(siteId: string) {
  const rows = await db
    .select({ w: workItems })
    .from(m)
    .innerJoin(workItems, eq(workItems.id, m.entityId))
    .where(
      and(
        eq(m.siteId, siteId),
        eq(m.entityType, 'WORK'),
        eq(m.isFeatured, true),
        eq(workItems.status, 'published'),
      ),
    )
    .orderBy(asc(m.displayOrder), desc(workItems.createdAt), asc(workItems.id))
    .limit(WORK_FEATURED_LIMIT);
  const lists = await cardLists(rows.map((r) => r.w.id));
  return rows.map((r) => slimCard(card(r.w, true, lists)));
}

type Option = { slug: string; name: string; logo: string | null; count: number };

/** How many cards have each entry, most first, then by name */
function tally(groups: { slug: string; name: string; logo: string | null }[][]): Option[] {
  const counts = new Map<string, Option>();
  for (const items of groups)
    for (const x of items.filter((y, i, all) => all.findIndex((z) => z.slug === y.slug) === i)) {
      const cur = counts.get(x.slug) ?? { ...x, count: 0 };
      cur.count += 1;
      counts.set(x.slug, cur);
    }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** The chips under the search box */
export const POPULAR = 6;

/**
 * GET /work/filters: total (the "All industries" count), the industries in the admin order, the platforms
 * and plugins most used first, and popular: the most used of both, each with the query key to send.
 * Only entries that at least one live project here has; the counts ignore the visitor's own filters.
 */
export async function workFilters(siteId: string) {
  const cards = await workCards(siteId);
  const order = await db
    .select({ slug: workCategories.slug })
    .from(workCategories)
    .where(eq(workCategories.status, 'published'))
    .orderBy(asc(workCategories.position), asc(workCategories.name));
  const industryCounts = new Map<string, { slug: string; name: string; count: number }>();
  for (const c of cards)
    for (const i of c.industries) {
      const cur = industryCounts.get(i.slug) ?? { ...i, count: 0 };
      cur.count += 1;
      industryCounts.set(i.slug, cur);
    }
  const industries = order.flatMap((o) => {
    const x = industryCounts.get(o.slug);
    return x ? [x] : [];
  });
  const platforms = tally(cards.map((c) => [...c.platforms, ...c.builtWith]));
  const plugins = tally(cards.map((c) => c.integrations));
  const popular = [
    ...platforms.map((x) => ({ ...x, param: 'platform' as const })),
    ...plugins.map((x) => ({ ...x, param: 'plugin' as const })),
  ]
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, POPULAR);
  return { total: cards.length, industries, platforms, plugins, popular };
}
