import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../config/db';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { caseStudies, caseStudyMetrics, contentSiteMappings as m, workItems } from '../db/schema';
import { encodeCursor } from '../lib/cursor';
import type { CaseStudyCursor } from '../validators/caseStudy.validator';
import { blockOut } from './caseStudyRows.service';

/*
 * Case studies on the website: only this site's, published and mapped to it (CASE_STUDY).
 * The shape is the website's contract (exprovia-web-frontend src/schemas/caseStudyPage.schema.ts).
 */

/** Everything one case study holds, in order: one relational query (the admin editor uses it too) */
export const caseStudyTree = {
  metrics: { orderBy: (x, o) => [o.asc(x.position)] },
  heroFacts: { orderBy: (x, o) => [o.asc(x.position)] },
  slides: { orderBy: (x, o) => [o.asc(x.position)] },
  phases: {
    orderBy: (x, o) => [o.asc(x.position)],
    with: {
      sections: {
        orderBy: (x, o) => [o.asc(x.position)],
        with: {
          blocks: {
            orderBy: (x, o) => [o.asc(x.position)],
            with: { items: { orderBy: (x, o) => [o.asc(x.position)] } },
          },
        },
      },
    },
  },
} satisfies NonNullable<Parameters<typeof db.query.caseStudies.findFirst>[0]>['with'];

/** One case study with its whole tree (the admin editor) */
export const loadCaseStudy = (id: string) =>
  db.query.caseStudies.findFirst({ where: eq(caseStudies.id, id), with: caseStudyTree });
type Tree = NonNullable<Awaited<ReturnType<typeof loadCaseStudy>>>;

const metricOut = (x: { value: string; label: string; detail: string | null }) => ({
  value: x.value,
  label: x.label,
  detail: x.detail,
});

/** The fields a listing card has (the page has them too) */
function summary(
  cs: typeof caseStudies.$inferSelect,
  metrics: { value: string; label: string; detail: string | null }[],
  featured: boolean,
) {
  return {
    slug: cs.slug,
    client: cs.client,
    headline: cs.headline,
    summary: cs.summary,
    demo: cs.demo,
    cover: cs.coverUrl ? { src: cs.coverUrl, alt: cs.coverAlt ?? '' } : null,
    metrics: metrics.map(metricOut),
    featured,
  };
}

const onSite = (siteId: string) =>
  and(eq(m.entityId, caseStudies.id), eq(m.entityType, 'CASE_STUDY'), eq(m.siteId, siteId));

/** "from … where": this case study's mapping row on this site, as csm (for the relational query) */
const mappingOf = (id: AnyPgColumn, siteId: string) =>
  sql`from content_site_mappings csm where csm.entity_id = ${id} and csm.entity_type = 'CASE_STUDY' and csm.site_id = ${siteId}`;

/**
 * GET /case-studies: in the site's Mappings order, then by client. With a limit, one page after the cursor
 * (if given) and nextCursor = where the next page starts (null on the last one); without, every one.
 * The cursor is the last card's sort key, so a case study added meanwhile never shifts or repeats a page.
 */
export async function caseStudyList(siteId: string, q: { limit?: number; cursor?: CaseStudyCursor } = {}) {
  const after = q.cursor
    ? sql`(${m.displayOrder}, ${caseStudies.client}, ${caseStudies.id}) > (${q.cursor.order}, ${q.cursor.client}, ${q.cursor.id}::uuid)`
    : undefined;
  const read = db
    .select({ cs: caseStudies, featured: m.isFeatured, order: m.displayOrder })
    .from(caseStudies)
    .innerJoin(m, onSite(siteId))
    .where(and(eq(caseStudies.status, 'published'), after))
    .orderBy(asc(m.displayOrder), asc(caseStudies.client), asc(caseStudies.id));
  const all = q.limit ? await read.limit(q.limit + 1) : await read;
  const rows = q.limit ? all.slice(0, q.limit) : all;
  const last = rows.at(-1);
  const nextCursor =
    q.limit && all.length > q.limit && last ? encodeCursor([last.order, last.cs.client, last.cs.id]) : null;
  return { items: await withMetrics(rows), nextCursor };
}

/** The cards of these rows, each with its metrics (one query for all of them) */
async function withMetrics(rows: { cs: typeof caseStudies.$inferSelect; featured: boolean }[]) {
  if (!rows.length) return [];
  const metrics = await db
    .select()
    .from(caseStudyMetrics)
    .where(
      inArray(
        caseStudyMetrics.caseStudyId,
        rows.map((r) => r.cs.id),
      ),
    )
    .orderBy(asc(caseStudyMetrics.position));
  return rows.map(({ cs, featured }) =>
    summary(
      cs,
      metrics.filter((x) => x.caseStudyId === cs.id),
      featured,
    ),
  );
}

/** The roadmap in the website's shape (sections: id = anchor) */
function phasesOut(phases: Tree['phases']) {
  return phases.map((p) => ({
    title: p.title,
    summary: p.summary,
    sections: p.sections.map((s) => ({
      id: s.anchor,
      navLabel: s.navLabel,
      title: s.title,
      intro: s.intro,
      aliases: s.aliases,
      blocks: s.blocks.map((b) => blockOut(b, b.items)),
    })),
  }));
}

/** The roadmap in the editor's shape (sections: anchor, isDemoTarget) */
export function roadmapOut(phases: Tree['phases']) {
  return phases.map((p) => ({
    title: p.title,
    summary: p.summary,
    sections: p.sections.map((s) => ({
      anchor: s.anchor,
      navLabel: s.navLabel,
      title: s.title,
      intro: s.intro,
      aliases: s.aliases,
      isDemoTarget: s.isDemoTarget,
      blocks: s.blocks.map((b) => blockOut(b, b.items)),
    })),
  }));
}

/**
 * The case studies of one project (Work item), for its Work page: this site's live ones, in its
 * Mappings order. [{ slug, client, headline, summary, cover, metrics (first 3) }]; [] = none.
 */
export async function caseStudiesOfWork(siteId: string, workId: string) {
  const rows = await db
    .select({ cs: caseStudies })
    .from(caseStudies)
    .innerJoin(m, onSite(siteId))
    .where(and(eq(caseStudies.workId, workId), eq(caseStudies.status, 'published')))
    .orderBy(asc(m.displayOrder), asc(caseStudies.client), asc(caseStudies.id));
  if (!rows.length) return [];
  const metrics = await db
    .select()
    .from(caseStudyMetrics)
    .where(
      inArray(
        caseStudyMetrics.caseStudyId,
        rows.map((r) => r.cs.id),
      ),
    )
    .orderBy(asc(caseStudyMetrics.position));
  return rows.map(({ cs }) => {
    // a card without the listing-only fields (demo, featured)
    const {
      demo: _demo,
      featured: _featured,
      ...card
    } = summary(cs, metrics.filter((x) => x.caseStudyId === cs.id).slice(0, 3), false);
    return card;
  });
}

/**
 * The project a case study is about, for its page: only when that Work item has a live page on
 * this site (published, page on and published, mapped). null = the section is hidden.
 */
async function projectOf(siteId: string, workId: string | null) {
  if (!workId) return null;
  const [w] = await db
    .select({ w: workItems })
    .from(workItems)
    .innerJoin(m, and(eq(m.entityId, workItems.id), eq(m.entityType, 'WORK'), eq(m.siteId, siteId)))
    .where(
      and(
        eq(workItems.id, workId),
        eq(workItems.status, 'published'),
        eq(workItems.hasPage, true),
        eq(workItems.pagePublished, true),
      ),
    )
    .limit(1);
  if (!w) return null;
  const {
    slug,
    client,
    headline,
    summary: text,
    heroCoverSrc,
    heroCoverAlt,
    visualKind,
    visualSrc,
    visualAlt,
  } = w.w;
  const image = heroCoverSrc
    ? { src: heroCoverSrc, alt: heroCoverAlt ?? '' }
    : visualKind === 'image' && visualSrc
      ? { src: visualSrc, alt: visualAlt ?? '' }
      : null;
  return { slug, client, headline, summary: text, image };
}

/** GET /case-studies/:slug: the whole page; null when it is missing, a draft, or not on this site */
export async function caseStudyDetail(siteId: string, slug: string) {
  const cs = await db.query.caseStudies.findFirst({
    // the relational query renames every column in here to its root alias, so the mapping row is
    // read through its own alias in plain SQL
    where: (cs) =>
      and(eq(cs.slug, slug), eq(cs.status, 'published'), sql`exists (select 1 ${mappingOf(cs.id, siteId)})`),
    with: caseStudyTree,
    extras: (cs) => ({
      featured:
        sql<boolean>`coalesce((select csm.is_featured ${mappingOf(cs.id, siteId)} limit 1), false)`.as(
          'featured',
        ),
    }),
  });
  if (!cs) return null;
  const demo = cs.phases.flatMap((p) => p.sections).find((s) => s.isDemoTarget);
  return {
    ...summary(cs, cs.metrics, cs.featured),
    hero: {
      eyebrow: cs.heroEyebrow,
      headline: cs.heroHeadline,
      coverCaption: cs.coverCaption,
      facts: cs.heroFacts.map((f) => ({ label: f.label, value: f.value })),
      demoSectionId: demo?.anchor ?? null,
    },
    showcase:
      cs.showcaseTitle && cs.slides.length
        ? {
            eyebrow: cs.showcaseEyebrow,
            title: cs.showcaseTitle,
            intro: cs.showcaseIntro,
            slides: cs.slides.map((x) => ({ src: x.src, alt: x.alt, title: x.title, caption: x.caption })),
          }
        : null,
    phases: phasesOut(cs.phases),
    project: await projectOf(siteId, cs.workId),
  };
}
