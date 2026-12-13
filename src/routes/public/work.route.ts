import { Hono } from 'hono';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../config/db';
import {
  contentSiteMappings,
  workCategories,
  workFacts,
  workGalleryItems,
  workHighlights,
  workItemCategories,
  workItems,
  workProcessSteps,
  workRelated,
  workResults,
  workSections,
  workServices,
  workStackItems,
  workTags,
  workTechGroups,
  workTechItems,
} from '../../db/schema';
import { notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { slugParam } from '../../validators/common.validator';
import { cached, siteCacheKey } from '../../services/cache.service';
import type { AppEnv } from '../../types';

const r = new Hono<AppEnv>();
import { caseStudiesOfWork } from '../../services/caseStudyPage.service';

const published = eq(workItems.status, 'published');
export const workPublicListQuery = z.object({
  featured: z.enum(['true', 'false']).optional(),
  category: z
    .string()
    .trim()
    .regex(/^[a-z][a-z0-9-]*$/)
    .max(100)
    .optional(),
});
type WorkCard = typeof workItems.$inferSelect & {
  categories: { slug: string; name: string }[];
  tags: string[];
  results: { value: string; label: string }[];
  stack: string[];
};

function cardShape(w: WorkCard) {
  const visual =
    w.visualKind === 'image'
      ? { kind: 'image', src: w.visualSrc ?? '', alt: w.visualAlt ?? '' }
      : w.visualKind === 'mockup'
        ? { kind: 'mockup', mockup: w.mockup ?? 'workwise' }
        : { kind: 'video' };
  return {
    id: w.slug,
    client: w.client,
    sector: w.sector,
    tone: w.tone,
    categories: w.categories,
    tags: w.tags,
    headline: w.headline,
    summary: w.summary,
    visual,
    overlay: { title: w.overlayTitle, text: w.overlayText },
    results: w.results,
    stack: w.stack,
    featured: w.featured,
    hasPage: w.hasPage && w.pagePublished,
    story: w.storyLabel && w.storyHref ? { label: w.storyLabel, href: w.storyHref } : undefined,
    updatedAt: w.updatedOn ?? w.updatedAt.toISOString().slice(0, 10),
  };
}

async function cardRows(siteId: string) {
  const rows = await db
    .select({ work: workItems, category: workCategories })
    .from(contentSiteMappings)
    .innerJoin(workItems, eq(workItems.id, contentSiteMappings.entityId))
    .leftJoin(workItemCategories, eq(workItemCategories.workId, workItems.id))
    .leftJoin(
      workCategories,
      and(eq(workCategories.id, workItemCategories.categoryId), eq(workCategories.status, 'published')),
    )
    .where(and(eq(contentSiteMappings.siteId, siteId), eq(contentSiteMappings.entityType, 'WORK'), published))
    .orderBy(asc(contentSiteMappings.displayOrder), asc(workItemCategories.position));
  const byId = new Map<string, WorkCard>();
  for (const { work, category } of rows) {
    const item = byId.get(work.id) ?? { ...work, categories: [], tags: [], results: [], stack: [] };
    if (category && !item.categories.some((x) => x.slug === category.slug))
      item.categories.push({ slug: category.slug, name: category.name });
    byId.set(work.id, item);
  }
  const out = [...byId.values()];
  for (const item of out) {
    const [tags, results, stack] = await Promise.all([
      db
        .select({ value: workTags.value })
        .from(workTags)
        .where(eq(workTags.workId, item.id))
        .orderBy(asc(workTags.position)),
      db
        .select({ value: workResults.value, label: workResults.label })
        .from(workResults)
        .where(eq(workResults.workId, item.id))
        .orderBy(asc(workResults.position)),
      db
        .select({ value: workStackItems.value })
        .from(workStackItems)
        .where(eq(workStackItems.workId, item.id))
        .orderBy(asc(workStackItems.position)),
    ]);
    item.tags = tags.map((x) => x.value);
    item.results = results;
    item.stack = stack.map((x) => x.value);
  }
  return out;
}

r.get('/', validate('query', workPublicListQuery), async (c) => {
  const site = c.get('site');
  const { featured, category } = c.req.valid('query');
  const data = await cached(
    siteCacheKey(site.id, `work:${featured ?? 'all'}:${category ?? 'all-categories'}`),
    300,
    async () =>
      (await cardRows(site.id))
        .filter((item) => featured === undefined || item.featured === (featured === 'true'))
        .filter(
          (item) =>
            category === undefined || item.categories.some((itemCategory) => itemCategory.slug === category),
        )
        .map(cardShape),
  );
  return c.json({ success: true, data });
});

r.get('/categories', async (c) => {
  const site = c.get('site');
  const data = await cached(siteCacheKey(site.id, 'work-categories'), 300, () =>
    db
      .selectDistinct({ slug: workCategories.slug, name: workCategories.name })
      .from(workCategories)
      .innerJoin(workItemCategories, eq(workItemCategories.categoryId, workCategories.id))
      .innerJoin(workItems, eq(workItems.id, workItemCategories.workId))
      .innerJoin(
        contentSiteMappings,
        and(
          eq(contentSiteMappings.entityId, workItems.id),
          eq(contentSiteMappings.entityType, 'WORK'),
          eq(contentSiteMappings.siteId, site.id),
        ),
      )
      .where(and(eq(workItems.status, 'published'), eq(workCategories.status, 'published')))
      .orderBy(asc(workCategories.name)),
  );
  return c.json({ success: true, data });
});

r.get('/:slug', validate('param', slugParam), async (c) => {
  const site = c.get('site');
  const { slug } = c.req.valid('param');
  const data = await cached(siteCacheKey(site.id, 'work-item', slug), 300, async () => {
    const [item] = await db
      .select({ work: workItems, mappingId: contentSiteMappings.id })
      .from(workItems)
      .innerJoin(
        contentSiteMappings,
        and(
          eq(contentSiteMappings.entityId, workItems.id),
          eq(contentSiteMappings.entityType, 'WORK'),
          eq(contentSiteMappings.siteId, site.id),
        ),
      )
      .where(
        and(
          eq(workItems.slug, slug),
          published,
          eq(workItems.hasPage, true),
          eq(workItems.pagePublished, true),
        ),
      )
      .limit(1);
    if (!item || !item.work.hasPage) throw notFound('Work item');
    const all = await cardRows(site.id);
    const card = all.find((x) => x.id === item.work.id);
    const id = item.work.id;
    const [results, facts, services, highlights, gallery, process, groups, sections, related] =
      await Promise.all([
        db
          .select({ value: workResults.value, label: workResults.label, detail: workResults.detail })
          .from(workResults)
          .where(eq(workResults.workId, id))
          .orderBy(asc(workResults.position)),
        db
          .select({ label: workFacts.label, value: workFacts.value })
          .from(workFacts)
          .where(eq(workFacts.workId, id))
          .orderBy(asc(workFacts.position)),
        db
          .select({ value: workServices.value })
          .from(workServices)
          .where(eq(workServices.workId, id))
          .orderBy(asc(workServices.position)),
        db
          .select({
            icon: workHighlights.icon,
            title: workHighlights.title,
            description: workHighlights.description,
          })
          .from(workHighlights)
          .where(eq(workHighlights.workId, id))
          .orderBy(asc(workHighlights.position)),
        db
          .select({ src: workGalleryItems.src, alt: workGalleryItems.alt, caption: workGalleryItems.caption })
          .from(workGalleryItems)
          .where(eq(workGalleryItems.workId, id))
          .orderBy(asc(workGalleryItems.position)),
        db
          .select({
            title: workProcessSteps.title,
            description: workProcessSteps.description,
            duration: workProcessSteps.duration,
          })
          .from(workProcessSteps)
          .where(eq(workProcessSteps.workId, id))
          .orderBy(asc(workProcessSteps.position)),
        db
          .select()
          .from(workTechGroups)
          .where(eq(workTechGroups.workId, id))
          .orderBy(asc(workTechGroups.position)),
        db.select().from(workSections).where(eq(workSections.workId, id)),
        db
          .select({ slug: workItems.slug })
          .from(workRelated)
          .innerJoin(workItems, eq(workItems.id, workRelated.relatedWorkId))
          .innerJoin(
            contentSiteMappings,
            and(
              eq(contentSiteMappings.entityId, workItems.id),
              eq(contentSiteMappings.entityType, 'WORK'),
              eq(contentSiteMappings.siteId, site.id),
            ),
          )
          .where(and(eq(workRelated.workId, id), eq(workItems.status, 'published')))
          .orderBy(asc(workRelated.position)),
      ]);
    const techStack = await Promise.all(
      groups.map(async (g) => ({
        group: g.name,
        items: (
          await db
            .select({ value: workTechItems.value })
            .from(workTechItems)
            .where(eq(workTechItems.groupId, g.id))
            .orderBy(asc(workTechItems.position))
        ).map((x) => x.value),
      })),
    );
    const section = (key: string) => {
      const s = sections.find((x) => x.sectionKey === key);
      return s ? { eyebrow: s.eyebrow, heading: s.heading, intro: s.intro } : undefined;
    };
    // the project's case studies (live on this site): cards that open /case-studies/<slug>
    const caseStudies = await caseStudiesOfWork(site.id, id);
    return {
      ...cardShape({ ...card!, ...item.work, results }),
      seo: {
        title: item.work.seoTitle ?? `${item.work.client} Project`,
        description: item.work.seoDescription ?? item.work.summary,
      },
      hero: {
        eyebrow: item.work.heroEyebrow,
        intro: item.work.heroIntro,
        cover: item.work.heroCoverSrc
          ? { src: item.work.heroCoverSrc, alt: item.work.heroCoverAlt ?? '' }
          : undefined,
        liveUrl: item.work.liveUrl,
      },
      facts,
      services: services.map((x) => x.value),
      overview: {
        ...section('overview'),
        challenge: item.work.challenge,
        solution: item.work.solution,
        outcome: item.work.outcome,
      },
      sectionHeadings: {
        overview: section('overview'),
        results: section('results'),
        features: section('highlights'),
        gallery: section('gallery'),
        process: section('process'),
        techStack: section('tech_stack'),
        related: section('related'),
      },
      highlights: { ...section('highlights'), items: highlights },
      caseStudies,
      gallery: { ...section('gallery'), items: gallery },
      process: { ...section('process'), steps: process },
      techStack: techStack.length
        ? techStack
        : (card?.stack ?? []).length
          ? [{ group: 'Technology', items: card?.stack ?? [] }]
          : [],
      testimonial: item.work.testimonialQuote
        ? {
            quote: item.work.testimonialQuote,
            name: item.work.testimonialName,
            role: item.work.testimonialRole,
            avatar: item.work.testimonialAvatarSrc
              ? { src: item.work.testimonialAvatarSrc, alt: item.work.testimonialAvatarAlt ?? '' }
              : undefined,
          }
        : undefined,
      related: related.map((x) => x.slug),
      cta:
        item.work.ctaLabel && item.work.ctaHref
          ? { label: item.work.ctaLabel, href: item.work.ctaHref }
          : undefined,
    };
  });
  return c.json({ success: true, data });
});

export default r;
