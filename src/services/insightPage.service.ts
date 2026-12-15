import { and, asc, desc, eq, exists, inArray, sql } from 'drizzle-orm';
import { db } from '../config/db';
import {
  contentSiteMappings as m,
  insightBlocks,
  insightCategories,
  INSIGHT_HOME_LIMIT,
  insightTableRows,
  insights,
  TONE_HEX,
  type InsightBlock,
} from '../db/schema';
import { nearestTone } from './solutionPage.service';
import { encodeInsightCursor, INLINE_RE, type InsightCursor } from '../validators/insight.validator';

/*
 * Insights on the website. Every answer is only this site's: published and mapped to it.
 * No author table: the website that shows the article is its author.
 */

/** The byline under the title: the website's own name */
export const SITE_AUTHOR_ROLE = 'Editorial team';
const siteAuthor = (siteName: string) => ({ name: siteName, role: SITE_AUTHOR_ROLE, avatarUrl: null });

/** The article's colour, else its category's, else purple; and the tone (p, s, t) nearest to it */
export function insightColor(color: string | null, categoryColor: string | null) {
  const hex = color ?? categoryColor ?? TONE_HEX.p;
  return { tone: nearestTone(hex), color: hex };
}

/** "Read **this** *now*, see [guide](/x)" → "Read this now, see guide": what a reader actually reads */
export function plainText(v: string) {
  return v.replace(
    INLINE_RE,
    (_m, ...g: (string | undefined)[]) => g.slice(0, 6).find((x) => x !== undefined) ?? '',
  );
}

const WORDS_PER_MINUTE = 200;
const words = (v: string | null | undefined) =>
  v ? plainText(v).trim().split(/\s+/).filter(Boolean).length : 0;

type BlockForCount = Pick<InsightBlock, 'type' | 'title' | 'text' | 'cite' | 'items' | 'caption' | 'code'> & {
  rows?: { cells: string[] }[];
};

/** Every word in the body (cells, captions and callout titles too), at 200 words a minute; at least 1 */
export function readMinutes(blocks: BlockForCount[]) {
  let n = 0;
  for (const b of blocks) {
    n += words(b.title) + words(b.text) + words(b.cite) + words(b.caption) + words(b.code);
    for (const item of b.items ?? []) n += words(item);
    for (const r of b.rows ?? []) for (const cell of r.cells) n += words(cell);
  }
  return Math.max(1, Math.ceil(n / WORDS_PER_MINUTE));
}

/** "What Is an AI Agent, Really?" → "what-is-an-ai-agent-really" */
export function headingId(v: string) {
  const s = plainText(v)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return /^[a-z]/.test(s) ? s : `section${s ? `-${s}` : ''}`;
}

/** Ids for the headings of one article, each used once: "faq", "faq-2", "faq-3" … */
function uniqueIds() {
  const used = new Set<string>();
  return (base: string) => {
    let id = base;
    for (let i = 2; used.has(id); i++) id = `${base}-${i}`;
    used.add(id);
    return id;
  };
}

/** Postgres date → "2026-12-08" */
const day = (v: string | null) => (v ? v.slice(0, 10) : null);

const published = eq(insights.status, 'published');
const onSite = (siteId: string) =>
  and(eq(m.entityType, 'INSIGHT'), eq(m.entityId, insights.id), eq(m.siteId, siteId));

type CardSource = {
  slug: string;
  title: string;
  excerpt: string;
  color: string | null;
  coverUrl: string | null;
  coverAlt: string | null;
  publishedAt: string | null;
  contentUpdatedAt: string | null;
  readMinutes: number | null;
};

function card(
  a: CardSource,
  category: { slug: string; color: string | null },
  ctx: { siteName: string; featured: boolean; minutes: number },
) {
  return {
    slug: a.slug,
    title: a.title,
    excerpt: a.excerpt,
    category: category.slug,
    ...insightColor(a.color, category.color),
    cover: { src: a.coverUrl ?? '', alt: a.coverAlt ?? '' },
    publishedAt: day(a.publishedAt),
    updatedAt: day(a.contentUpdatedAt),
    readMinutes: a.readMinutes ?? ctx.minutes,
    author: siteAuthor(ctx.siteName),
    featured: ctx.featured,
    published: true as const,
  };
}

/** Body words of many articles at once: one query for blocks, one for table rows */
async function minutesFor(ids: string[]) {
  if (!ids.length) return new Map<string, number>();
  const blocks = await db
    .select({
      id: insightBlocks.id,
      insightId: insightBlocks.insightId,
      type: insightBlocks.type,
      title: insightBlocks.title,
      text: insightBlocks.text,
      cite: insightBlocks.cite,
      items: insightBlocks.items,
      caption: insightBlocks.caption,
      code: insightBlocks.code,
    })
    .from(insightBlocks)
    .where(inArray(insightBlocks.insightId, ids));
  const tableIds = blocks.filter((b) => b.type === 'table').map((b) => b.id);
  const rows = tableIds.length
    ? await db
        .select({ blockId: insightTableRows.blockId, cells: insightTableRows.cells })
        .from(insightTableRows)
        .where(inArray(insightTableRows.blockId, tableIds))
    : [];
  const byArticle = new Map<string, BlockForCount[]>();
  for (const b of blocks) {
    const list = byArticle.get(b.insightId) ?? [];
    list.push({ ...b, rows: rows.filter((r) => r.blockId === b.id) });
    byArticle.set(b.insightId, list);
  }
  return new Map(ids.map((id) => [id, readMinutes(byArticle.get(id) ?? [])]));
}

/** No limit asked: the whole list (the sitemap), up to this many */
const LIST_MAX = 1000;
/** A published article with no date sorts first, as Postgres puts NULL first in a descending order */
const NO_DATE = '9999-12-31';
const sortDate = sql`coalesce(${insights.publishedAt}, ${NO_DATE}::date)`;

export type InsightListQuery = {
  limit?: number;
  cursor?: InsightCursor;
  category?: string;
  featured?: 'true' | 'false';
};

/**
 * The listing, newest first (date, then title, then id): one page of it. The cursor is the sort key of the
 * last card of the page before, so a new article never shifts or repeats the cards of the next page.
 * nextCursor is null on the last page.
 */
export async function insightList(site: { id: string; name: string }, q: InsightListQuery = {}) {
  const limit = q.limit ?? LIST_MAX;
  const after = q.cursor
    ? sql`(${sortDate} < ${q.cursor.date}::date or (${sortDate} = ${q.cursor.date}::date and (${insights.title} > ${q.cursor.title} or (${insights.title} = ${q.cursor.title} and ${insights.id} > ${q.cursor.id}::uuid))))`
    : undefined;
  const rows = await db
    .select({
      a: insights,
      c: { slug: insightCategories.slug, color: insightCategories.color },
      featured: m.isFeatured,
    })
    .from(insights)
    .innerJoin(insightCategories, eq(insights.categoryId, insightCategories.id))
    .innerJoin(m, onSite(site.id))
    .where(
      and(
        published,
        after,
        q.category ? eq(insightCategories.slug, q.category) : undefined,
        q.featured ? eq(m.isFeatured, q.featured === 'true') : undefined,
      ),
    )
    .orderBy(desc(sortDate), asc(insights.title), asc(insights.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  const nextCursor =
    rows.length > limit && last
      ? encodeInsightCursor({ date: day(last.a.publishedAt) ?? NO_DATE, title: last.a.title, id: last.a.id })
      : null;
  const minutes = await minutesFor(page.filter((r) => r.a.readMinutes === null).map((r) => r.a.id));
  return {
    items: page.map(({ a, c, featured }) =>
      card(a, c, { siteName: site.name, featured, minutes: minutes.get(a.id) ?? 1 }),
    ),
    nextCursor,
  };
}

/**
 * The home page: only the articles the admin put on it (Mappings → Insights → On the home page), published,
 * in the Mappings order, at most INSIGHT_HOME_LIMIT. Nothing else is added when there are fewer.
 */
export async function insightHome(site: { id: string; name: string }) {
  const rows = await db
    .select({
      a: insights,
      c: { slug: insightCategories.slug, color: insightCategories.color },
      featured: m.isFeatured,
    })
    .from(insights)
    .innerJoin(insightCategories, eq(insights.categoryId, insightCategories.id))
    .innerJoin(m, onSite(site.id))
    .where(and(published, eq(m.isOnHome, true)))
    .orderBy(asc(m.displayOrder), asc(m.id))
    .limit(INSIGHT_HOME_LIMIT);
  const minutes = await minutesFor(rows.filter((r) => r.a.readMinutes === null).map((r) => r.a.id));
  return rows.map(({ a, c, featured }) =>
    card(a, c, { siteName: site.name, featured, minutes: minutes.get(a.id) ?? 1 }),
  );
}

/** The categories this site has a published article in, in the admin's order (the filter on /insights) */
export async function insightCategoriesPublic(site: { id: string }) {
  const used = db
    .select({ one: sql`1` })
    .from(insights)
    .innerJoin(m, onSite(site.id))
    .where(and(published, eq(insights.categoryId, insightCategories.id)));
  const rows = await db
    .select()
    .from(insightCategories)
    .where(exists(used))
    .orderBy(asc(insightCategories.position), asc(insightCategories.label));
  return rows.map((c) => ({
    id: c.slug,
    label: c.label,
    tag: c.tag,
    ...insightColor(null, c.color),
    order: c.position,
  }));
}

type FullBlock = InsightBlock & { rows: { isHeader: boolean; cells: string[] }[] };

/** One block for the website: only the fields of its type */
function blockOut(b: FullBlock, nextId: (base: string) => string) {
  switch (b.type) {
    case 'heading':
      return { type: b.type, level: b.level, id: nextId(b.anchor ?? headingId(b.text ?? '')), text: b.text };
    case 'paragraph':
      return { type: b.type, text: b.text };
    case 'quote':
      return { type: b.type, text: b.text, cite: b.cite };
    case 'callout':
      return { type: b.type, title: b.title, text: b.text };
    case 'list':
      return { type: b.type, ordered: !!b.ordered, items: b.items };
    case 'image':
      return { type: b.type, src: b.imageUrl, alt: b.imageAlt, caption: b.caption };
    case 'code':
      return { type: b.type, language: b.language, code: b.code };
    case 'table': {
      const head = b.rows[0]?.isHeader ? b.rows[0] : null;
      return {
        type: b.type,
        header: head?.cells ?? [],
        rows: b.rows.filter((r) => r !== head).map((r) => r.cells),
      };
    }
  }
}

/** The whole article, or null when it is a draft, not on this site, or missing (the route says 404) */
export async function insightDetail(site: { id: string; name: string }, slug: string) {
  const [hit] = await db
    .select({ id: insights.id, featured: m.isFeatured })
    .from(insights)
    .innerJoin(m, onSite(site.id))
    .where(and(eq(insights.slug, slug), published))
    .limit(1);
  if (!hit) return null;

  const a = await db.query.insights.findFirst({
    where: eq(insights.id, hit.id),
    with: {
      category: true,
      blocks: {
        orderBy: (b, { asc }) => [asc(b.position)],
        with: { rows: { orderBy: (r, { asc }) => [asc(r.position)] } },
      },
      faqs: { orderBy: (f, { asc }) => [asc(f.position)] },
      related: {
        orderBy: (r, { asc }) => [asc(r.position)],
        with: { related: { columns: { id: true, slug: true, status: true } } },
      },
    },
  });
  if (!a) return null;

  // related: only those this reader can open (published and on this site)
  const relatedIds = a.related.filter((r) => r.related.status === 'published').map((r) => r.related.id);
  const onThisSite = relatedIds.length
    ? new Set(
        (
          await db
            .select({ id: m.entityId })
            .from(m)
            .where(and(eq(m.entityType, 'INSIGHT'), eq(m.siteId, site.id), inArray(m.entityId, relatedIds)))
        ).map((r) => r.id),
      )
    : new Set<string>();

  const nextId = uniqueIds();
  return {
    ...card(a, a.category, { siteName: site.name, featured: hit.featured, minutes: readMinutes(a.blocks) }),
    seo: {
      title: a.seoTitle ?? a.title,
      description: a.seoDescription ?? a.excerpt,
      focusKeyword: a.focusKeyword,
      keywords: a.keywords,
    },
    takeaways: a.takeaways,
    body: a.blocks.map((b) => blockOut(b, nextId)),
    faqs: a.faqs.map((f) => ({ question: f.question, answer: f.answer })),
    related: a.related.filter((r) => onThisSite.has(r.related.id)).map((r) => r.related.slug),
  };
}
