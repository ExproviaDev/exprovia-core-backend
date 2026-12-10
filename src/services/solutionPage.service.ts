import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '../config/db';
import {
  contentSiteMappings as m,
  services,
  solutionDefaultProcess,
  solutionDefaultProcessSteps,
  solutionGroups,
  solutions,
  SOLUTION_TONES,
  type SolutionTone,
  TONE_HEX,
} from '../db/schema';
import { categoryShownOn } from './siteAccess.service';

/*
 * Solutions as the website wants them: the shape of solutionPage.schema.ts (exprovia-web-frontend),
 * with icons as Lucide names (`icon`, e.g. LuFactory). `iconUrl` is the old Cloudinary SVG: the
 * website draws it only while `icon` is null.
 */

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** The website tone (p, s, t) closest to a colour */
export function nearestTone(hex: string): SolutionTone {
  const [r, g, b] = rgb(hex);
  const dist = (t: SolutionTone) => {
    const [r2, g2, b2] = rgb(TONE_HEX[t]);
    return (r! - r2!) ** 2 + (g! - g2!) ** 2 + (b! - b2!) ** 2;
  };
  return SOLUTION_TONES.reduce((best, t) => (dist(t) < dist(best) ? t : best));
}

/**
 * A colour and its tone. A null colour takes both from its place: p, s, t, p, s, t …
 * tone is for the website's .c-p / .c-s / .c-t classes; color is the exact #RRGGBB.
 */
export function colorAt(color: string | null, index: number): { tone: SolutionTone; color: string } {
  if (color) return { tone: nearestTone(color), color };
  const tone = SOLUTION_TONES[((index % 3) + 3) % 3]!;
  return { tone, color: TONE_HEX[tone] };
}

/** "2026-12-08" */
export const dateOnly = (d: Date) => d.toISOString().slice(0, 10);

/** Each solution's place in its group (0, 1, 2 …), by group_position: the tone fallback */
export function groupIndexSql() {
  return sql<number>`(row_number() OVER (PARTITION BY ${solutions.groupId} ORDER BY ${solutions.groupPosition}, ${solutions.name}, ${solutions.id}) - 1)::int`;
}

/** One relational query: the page and every tab */
export function loadSolution(where: { id: string } | { slug: string }) {
  return db.query.solutions.findFirst({
    where: 'id' in where ? eq(solutions.id, where.id) : eq(solutions.slug, where.slug),
    with: {
      group: true,
      sections: true,
      stats: { orderBy: (t, { asc: a }) => [a(t.block), a(t.position)] },
      challenges: { orderBy: (t, { asc: a }) => a(t.position) },
      capabilities: { orderBy: (t, { asc: a }) => a(t.position) },
      processSteps: { orderBy: (t, { asc: a }) => a(t.position) },
      faqs: { orderBy: (t, { asc: a }) => a(t.position) },
      services: { orderBy: (t, { asc: a }) => a(t.position), with: { service: true } },
      related: { orderBy: (t, { asc: a }) => a(t.position), with: { related: true } },
    },
  });
}
export type FullSolution = NonNullable<Awaited<ReturnType<typeof loadSolution>>>;

/** The default process: its heading row (may be missing) and its steps */
export async function loadDefaultProcess() {
  const [head, steps] = await Promise.all([
    db.select().from(solutionDefaultProcess).where(eq(solutionDefaultProcess.id, 1)),
    db.select().from(solutionDefaultProcessSteps).orderBy(asc(solutionDefaultProcessSteps.position)),
  ]);
  return {
    eyebrow: head[0]?.eyebrow ?? null,
    heading: head[0]?.heading ?? null,
    intro: head[0]?.intro ?? null,
    steps: steps.map((s) => ({ title: s.title, description: s.description, duration: s.duration })),
  };
}
export type DefaultProcess = Awaited<ReturnType<typeof loadDefaultProcess>>;

/** What this website may show next to the page: published services and solutions mapped here */
export type SiteView = { serviceIds: Set<string>; solutionIds: Set<string> };

/** Of these services and solutions, the ones this website shows (published + its own mapping row) */
export async function siteView(
  siteId: string,
  serviceIds: string[],
  solutionIds: string[],
): Promise<SiteView> {
  const [svc, sol] = await Promise.all([
    serviceIds.length
      ? db
          .select({ id: services.id })
          .from(services)
          .innerJoin(m, and(eq(m.entityId, services.id), eq(m.entityType, 'SERVICE'), eq(m.siteId, siteId)))
          .where(
            and(
              inArray(services.id, serviceIds),
              eq(services.status, 'published'),
              categoryShownOn(siteId, services.categoryId),
            ),
          )
      : [],
    solutionIds.length
      ? db
          .select({ id: solutions.id })
          .from(solutions)
          .innerJoin(m, and(eq(m.entityId, solutions.id), eq(m.entityType, 'SOLUTION'), eq(m.siteId, siteId)))
          .where(and(inArray(solutions.id, solutionIds), eq(solutions.status, 'published')))
      : [],
  ]);
  return { serviceIds: new Set(svc.map((s) => s.id)), solutionIds: new Set(sol.map((s) => s.id)) };
}

const heading = (
  s: { eyebrow: string | null; heading: string | null; intro: string | null } | undefined,
) => ({
  eyebrow: s?.eyebrow ?? null,
  heading: s?.heading ?? null,
  intro: s?.intro ?? null,
});

/** A section with no items goes as null: the website hides it */
const section = <T extends object>(items: unknown[], value: T): T | null => (items.length ? value : null);

/**
 * The whole page. `view` limits services and related to what this website shows;
 * without it (admin preview) every linked one is listed.
 */
export function buildSolutionPage(
  s: FullSolution,
  opts: { index: number; featured: boolean; defaultProcess: DefaultProcess; view?: SiteView },
) {
  const sec = (key: string) => s.sections.find((x) => x.sectionKey === key);
  const stats = (block: 'hero' | 'results') =>
    s.stats.filter((x) => x.block === block).map((x) => ({ value: x.value, label: x.label }));
  const { view } = opts;

  const ownSteps = s.processSteps.map((p) => ({
    title: p.title,
    description: p.description,
    duration: p.duration,
  }));
  const process = s.useDefaultProcess
    ? section(opts.defaultProcess.steps, {
        ...heading(opts.defaultProcess),
        steps: opts.defaultProcess.steps,
      })
    : section(ownSteps, { ...heading(sec('process')), steps: ownSteps });

  const challenges = s.challenges.map((c) => ({ title: c.title, description: c.description }));
  const capabilities = s.capabilities.map((c) => ({
    icon: c.icon,
    iconUrl: c.iconUrl,
    title: c.title,
    description: c.description,
  }));
  const results = stats('results');
  const faqs = s.faqs.map((f) => ({ question: f.question, answer: f.answer }));

  return {
    slug: s.slug,
    name: s.name,
    group: s.group.slug,
    ...colorAt(s.color, opts.index),
    icon: s.icon,
    iconUrl: s.iconUrl,
    summary: s.summary,
    featured: opts.featured,
    updatedAt: dateOnly(s.updatedAt),
    seo: { title: s.seoTitle, description: s.seoDescription },
    hero: {
      eyebrow: s.heroEyebrow,
      heading: s.heroHeading,
      intro: s.heroIntro,
      highlights: s.heroHighlights,
      stats: stats('hero'),
    },
    challenges: section(challenges, { ...heading(sec('challenges')), items: challenges }),
    capabilities: section(capabilities, { ...heading(sec('capabilities')), items: capabilities }),
    process,
    results: section(results, { ...heading(sec('results')), items: results, note: s.resultsNote }),
    serviceIds: s.services
      .filter((x) => !view || view.serviceIds.has(x.serviceId))
      .map((x) => x.service.slug),
    faqs: section(faqs, { ...heading(sec('faqs')), items: faqs }),
    related: s.related.filter((x) => !view || view.solutionIds.has(x.relatedId)).map((x) => x.related.slug),
    cta: {
      heading: s.ctaHeading,
      text: s.ctaText,
      primary: s.ctaLabel && s.ctaHref ? { label: s.ctaLabel, href: s.ctaHref } : null,
      highlights: s.ctaHighlights,
    },
  };
}

/** Hero and CTA are what a page needs before it can go live */
export const missingForPublish = (s: {
  heroHeading: string;
  heroIntro: string;
  ctaHeading: string;
  ctaText: string;
}) => (['heroHeading', 'heroIntro', 'ctaHeading', 'ctaText'] as const).filter((k) => !s[k]?.trim());

/** The place of one solution in its group (for the tone fallback) */
export async function indexInGroup(id: string, groupId: string): Promise<number> {
  const rows = await db
    .select({ id: solutions.id, index: groupIndexSql() })
    .from(solutions)
    .where(eq(solutions.groupId, groupId));
  return rows.find((r) => r.id === id)?.index ?? 0;
}

// ───────── Website lists (each only this website's rows, see content_site_mappings) ─────────

/** Published groups mapped to this site, in this site's order. `order` = its display_order. */
export async function siteGroups(siteId: string) {
  const rows = await db
    .select({
      slug: solutionGroups.slug,
      anchor: solutionGroups.anchor,
      label: solutionGroups.label,
      title: solutionGroups.title,
      intro: solutionGroups.intro,
      icon: solutionGroups.icon,
      iconUrl: solutionGroups.iconUrl,
      color: solutionGroups.color,
      statLabel: solutionGroups.statLabel,
      badge: solutionGroups.badge,
      order: m.displayOrder,
      featured: m.isFeatured, // on the home page (Mappings → Solution groups)
    })
    .from(solutionGroups)
    .innerJoin(
      m,
      and(eq(m.entityId, solutionGroups.id), eq(m.entityType, 'SOLUTION_GROUP'), eq(m.siteId, siteId)),
    )
    .where(eq(solutionGroups.status, 'published'))
    .orderBy(asc(m.displayOrder), asc(solutionGroups.position), asc(solutionGroups.slug));
  return rows.map(({ slug, anchor, color, ...g }, i) => ({
    id: slug,
    anchor: anchor ?? slug,
    ...g,
    ...colorAt(color, i),
  }));
}

/**
 * Published pages mapped to this site, listing fields only. Ordered by this site's group order
 * (a group not on this site goes last), then the place in the group. A page stays in the list
 * when its group is unpublished or not on this site: the website leaves it out of the menu only.
 */
export async function sitePages(siteId: string) {
  const idx = db
    .select({ id: solutions.id, index: groupIndexSql().as('group_index') })
    .from(solutions)
    .as('idx');
  const gm = alias(m, 'gm');
  const rows = await db
    .select({
      slug: solutions.slug,
      name: solutions.name,
      group: solutionGroups.slug,
      groupId: solutions.groupId,
      groupPublished: sql<boolean>`${solutionGroups.status} = 'published' AND ${gm.id} IS NOT NULL`,
      color: solutions.color,
      index: idx.index,
      icon: solutions.icon,
      iconUrl: solutions.iconUrl,
      imageUrl: solutions.imageUrl,
      summary: solutions.summary,
      featured: m.isFeatured,
      updatedAt: solutions.updatedAt,
    })
    .from(solutions)
    .innerJoin(m, and(eq(m.entityId, solutions.id), eq(m.entityType, 'SOLUTION'), eq(m.siteId, siteId)))
    .innerJoin(solutionGroups, eq(solutionGroups.id, solutions.groupId))
    .innerJoin(idx, eq(idx.id, solutions.id))
    .leftJoin(
      gm,
      and(eq(gm.entityId, solutions.groupId), eq(gm.entityType, 'SOLUTION_GROUP'), eq(gm.siteId, siteId)),
    )
    .where(eq(solutions.status, 'published'))
    .orderBy(
      sql`${gm.displayOrder} ASC NULLS LAST`,
      asc(solutionGroups.position),
      asc(solutions.groupPosition),
      asc(solutions.name),
    );
  return rows.map(({ color, index, updatedAt, ...p }) => ({
    ...p,
    ...colorAt(color, index),
    updatedAt: dateOnly(updatedAt),
  }));
}

/** The website shows a page when it is published and mapped here. null = 404 (never 403, see spec 5). */
export async function sitePage(siteId: string, slug: string) {
  const [hit] = await db
    .select({ id: solutions.id, featured: m.isFeatured })
    .from(solutions)
    .innerJoin(m, and(eq(m.entityId, solutions.id), eq(m.entityType, 'SOLUTION'), eq(m.siteId, siteId)))
    .where(and(eq(solutions.slug, slug), eq(solutions.status, 'published')))
    .limit(1);
  if (!hit) return null;
  const full = await loadSolution({ id: hit.id });
  if (!full) return null;
  const [index, defaultProcess, view] = await Promise.all([
    indexInGroup(full.id, full.groupId),
    loadDefaultProcess(),
    siteView(
      siteId,
      full.services.map((x) => x.serviceId),
      full.related.map((x) => x.relatedId),
    ),
  ]);
  return buildSolutionPage(full, { index, featured: hit.featured, defaultProcess, view });
}

export const MENU_ITEMS_PER_COLUMN = 7;

/**
 * The Solutions columns of the mega menu: each published group on this site with at least one
 * published page on this site, in this site's order; at most 7 items each.
 */
export async function solutionMenuColumns(siteId: string) {
  const [groups, pages] = await Promise.all([siteGroups(siteId), sitePages(siteId)]);
  return groups
    .map((g) => ({ g, items: pages.filter((p) => p.group === g.id) }))
    .filter(({ items }) => items.length > 0)
    .map(({ g, items }, gi) => {
      const href = `/solutions#${g.anchor}`;
      return {
        id: `solutions-${gi + 1}`,
        menu: 'solutions',
        category_title: g.label,
        icon: g.icon,
        iconUrl: g.iconUrl,
        tone: g.tone,
        color: g.color,
        href,
        view_all: { label: 'View all', href },
        items: items.slice(0, MENU_ITEMS_PER_COLUMN).map((p, i) => ({
          id: `solutions-${gi + 1}-${i + 1}`,
          label: p.name,
          href: `/solutions/${p.slug}`,
        })),
      };
    });
}

// ───────── The four website APIs (like the services: home, menu, /solutions, one page) ─────────

/**
 * GET /public/solutions: this site's groups, in its order, each with its live pages (cards).
 * A group with no page on this site is left out. featuredOnly → only the home page groups.
 */
export async function siteSolutionGroups(siteId: string, featuredOnly = false) {
  const [groups, pages] = await Promise.all([siteGroups(siteId), sitePages(siteId)]);
  return groups
    .filter((g) => !featuredOnly || g.featured)
    .map((g) => ({
      ...g,
      solutions: pages
        .filter((p) => p.group === g.id)
        .map(({ group: _g, groupId: _id, groupPublished: _p, ...p }) => p),
    }))
    .filter((g) => g.solutions.length > 0);
}

/**
 * GET /public/solutions/menu: only what the mega menu needs. Same groups and order as above;
 * at most 7 pages a column (hasMore → show "View all").
 */
export async function siteSolutionMenu(siteId: string) {
  const groups = await siteSolutionGroups(siteId);
  return groups.map((g) => ({
    id: g.id,
    label: g.label,
    href: `/solutions#${g.anchor}`,
    icon: g.icon,
    iconUrl: g.iconUrl,
    tone: g.tone,
    color: g.color,
    hasMore: g.solutions.length > MENU_ITEMS_PER_COLUMN,
    solutions: g.solutions.slice(0, MENU_ITEMS_PER_COLUMN).map((p) => ({
      name: p.name,
      slug: p.slug,
      href: `/solutions/${p.slug}`,
    })),
  }));
}
