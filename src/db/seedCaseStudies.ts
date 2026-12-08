import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../config/db';
import { toRows } from '../services/caseStudyRows.service';
import {
  createCaseStudySchema,
  heroFactsSchema,
  metricsSchema,
  patchCaseStudySchema,
  roadmapSchema,
  slidesSchema,
} from '../validators/caseStudy.validator';
import {
  caseStudies,
  caseStudyBlockItems,
  caseStudyBlocks,
  caseStudyHeroFacts,
  caseStudyMetrics,
  caseStudyPhases,
  caseStudySections,
  caseStudySlides,
  contentSiteMappings,
} from './schema';

/*
 * The website's six sample case studies (copied from exprovia-web-frontend src/mocks/caseStudies).
 * The JSON files are only the seed's input: each one goes through the admin zod schemas and toRows(),
 * and lands in plain rows. Nothing is stored as JSON.
 */

export const CASE_STUDY_SEED_DIR = join(process.cwd(), 'src/db/seed-data/case-studies');
/** First on every website, and the featured one */
const FIRST = 'velora';

/** The website's page shape, loosely: only what the seed reads */
const pageFile = z.object({
  slug: z.string(),
  client: z.string(),
  headline: z.string(),
  summary: z.string(),
  demo: z.boolean().optional(),
  cover: z.object({ src: z.string(), alt: z.string() }),
  metrics: z.array(z.unknown()).optional(),
  hero: z.object({
    eyebrow: z.string().nullish(),
    headline: z.string(),
    coverCaption: z.string().nullish(),
    facts: z.array(z.unknown()).optional(),
    demoSectionId: z.string().nullish(),
  }),
  showcase: z
    .object({
      eyebrow: z.string().nullish(),
      title: z.string(),
      intro: z.string().nullish(),
      slides: z.array(z.unknown()),
    })
    .nullish(),
  phases: z.array(
    z.object({
      title: z.string(),
      summary: z.string().nullish(),
      sections: z.array(z.object({ id: z.string(), aliases: z.array(z.string()).optional() }).passthrough()),
    }),
  ),
});

/** One page file → what the admin tabs would send: the same checks as the dashboard's saves */
export function pageToInput(raw: unknown) {
  const p = pageFile.parse(raw);
  return {
    create: createCaseStudySchema.parse(p),
    patch: patchCaseStudySchema.parse({
      demo: p.demo ?? false,
      coverUrl: p.cover.src,
      coverAlt: p.cover.alt,
      heroHeadline: p.hero.headline,
      heroEyebrow: p.hero.eyebrow ?? null,
      coverCaption: p.hero.coverCaption ?? null,
      showcaseTitle: p.showcase?.title ?? null,
      showcaseEyebrow: p.showcase?.eyebrow ?? null,
      showcaseIntro: p.showcase?.intro ?? null,
    }),
    metrics: metricsSchema.parse({ items: p.metrics ?? [] }).items,
    heroFacts: heroFactsSchema.parse({ items: p.hero.facts ?? [] }).items,
    slides: slidesSchema.parse({ items: p.showcase?.slides ?? [] }).items,
    roadmap: roadmapSchema.parse({
      phases: p.phases.map((ph) => ({
        ...ph,
        sections: ph.sections.map(({ id, ...s }) => ({
          ...s,
          anchor: id,
          isDemoTarget: id === p.hero.demoSectionId,
        })),
      })),
    }),
  };
}

export function readCaseStudyFiles() {
  return readdirSync(CASE_STUDY_SEED_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(join(CASE_STUDY_SEED_DIR, f), 'utf8')) as { slug: string })
    .sort((a, b) => (a.slug === FIRST ? -1 : b.slug === FIRST ? 1 : a.slug.localeCompare(b.slug)));
}

/** All six, published, on every website; Velora first and featured. Skips a slug that is already there. */
export async function seedCaseStudies(siteIds: string[]) {
  const files = readCaseStudyFiles();
  const existing = new Set(
    (
      await db
        .select({ slug: caseStudies.slug })
        .from(caseStudies)
        .where(
          inArray(
            caseStudies.slug,
            files.map((f) => f.slug),
          ),
        )
    ).map((r) => r.slug),
  );
  let created = 0;
  for (const [order, file] of files.entries()) {
    if (existing.has(file.slug)) continue;
    const input = pageToInput(file);
    await db.transaction(async (tx) => {
      const [cs] = await tx
        .insert(caseStudies)
        .values({ ...input.create, ...input.patch, status: 'published', publishedAt: new Date() })
        .returning({ id: caseStudies.id });
      const id = cs!.id;
      const own = <T extends object>(items: T[]) =>
        items.map((x, position) => ({ caseStudyId: id, position, ...x }));
      if (input.metrics.length) await tx.insert(caseStudyMetrics).values(own(input.metrics));
      if (input.heroFacts.length) await tx.insert(caseStudyHeroFacts).values(own(input.heroFacts));
      if (input.slides.length) await tx.insert(caseStudySlides).values(own(input.slides));
      const rows = toRows(id, input.roadmap);
      if (rows.phases.length) await tx.insert(caseStudyPhases).values(rows.phases);
      if (rows.sections.length) await tx.insert(caseStudySections).values(rows.sections);
      if (rows.blocks.length) await tx.insert(caseStudyBlocks).values(rows.blocks);
      if (rows.items.length) await tx.insert(caseStudyBlockItems).values(rows.items);
      await tx
        .insert(contentSiteMappings)
        .values(
          siteIds.map((siteId) => ({
            siteId,
            entityType: 'CASE_STUDY' as const,
            entityId: id,
            displayOrder: order + 1,
            isFeatured: file.slug === FIRST,
          })),
        )
        .onConflictDoNothing();
    });
    created++;
  }
  return created;
}
