import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../config/db';
import {
  contentSiteMappings as m,
  workCategories,
  workFaqs,
  workGalleryItems,
  workItemIntegrationGroups,
  workWorkflowSteps,
  workIntegrations,
  workItemCategories,
  workProjectFeatures,
  workItemIntegrations,
  workItems,
  workItemTechnologies,
  workRelated,
  workSizes,
  workTechnologies,
  workItemTechnologyAlternatives,
  type WorkItem,
} from '../db/schema';
import { caseStudiesOfWork, liveCaseStudySlug } from './caseStudyPage.service';

/*
 * The Work pages of a website: the /work list (cards with filters) and one project page.
 * Only published projects mapped to the site (Mappings → Work), in the Mappings order.
 * Catalog entries (features, technologies, plugins) come with the text written once in the catalog.
 */

type Named = { slug: string; name: string };
type Logo = Named & { logo: string | null };

const byWork = <T extends { workId: string }>(rows: T[]) => {
  const map = new Map<string, T[]>();
  for (const r of rows) map.set(r.workId, [...(map.get(r.workId) ?? []), r]);
  return (id: string) => map.get(id) ?? [];
};

const day = (d: Date) => d.toISOString().slice(0, 10);

/** The site's live projects, in its Mappings order, with Featured */
async function siteWorks(siteId: string) {
  return db
    .select({ w: workItems, featured: m.isFeatured })
    .from(m)
    .innerJoin(workItems, eq(workItems.id, m.entityId))
    .where(and(eq(m.siteId, siteId), eq(m.entityType, 'WORK'), eq(workItems.status, 'published')))
    .orderBy(asc(m.displayOrder), asc(workItems.sortOrder), asc(workItems.title), asc(workItems.id));
}

/** The lists every card shows, read for many projects at once */
export async function cardLists(ids: string[]) {
  if (!ids.length) {
    const none = () => [];
    return { industries: none, features: none, tech: none, integrations: none, sizes: [] };
  }
  const [industries, features, tech, integrations, sizes] = await Promise.all([
    db
      .select({ workId: workItemCategories.workId, slug: workCategories.slug, name: workCategories.name })
      .from(workItemCategories)
      .innerJoin(workCategories, eq(workCategories.id, workItemCategories.categoryId))
      .where(and(inArray(workItemCategories.workId, ids), eq(workCategories.status, 'published')))
      .orderBy(asc(workItemCategories.position)),
    db
      .select({
        workId: workProjectFeatures.workId,
        name: workProjectFeatures.name,
        icon: workProjectFeatures.icon,
      })
      .from(workProjectFeatures)
      .where(inArray(workProjectFeatures.workId, ids))
      .orderBy(asc(workProjectFeatures.position)),
    db
      .select({
        workId: workItemTechnologies.workId,
        role: workItemTechnologies.role,
        id: workTechnologies.id,
        slug: workTechnologies.slug,
        name: workTechnologies.name,
        logo: workTechnologies.logoSrc,
        // what the stack section says, as written on this project
        layer: workItemTechnologies.layer,
        summary: workItemTechnologies.summary,
        whyUsed: workItemTechnologies.whyUsed,
        compareNote: workItemTechnologies.compareNote,
      })
      .from(workItemTechnologies)
      .innerJoin(workTechnologies, eq(workTechnologies.id, workItemTechnologies.technologyId))
      .where(inArray(workItemTechnologies.workId, ids))
      .orderBy(asc(workItemTechnologies.position)),
    db
      .select({
        workId: workItemIntegrations.workId,
        slug: workIntegrations.slug,
        name: workIntegrations.name,
        logo: workIntegrations.logoSrc,
        // the card it is in on this project, and what it did there
        title: workItemIntegrations.title,
        note: workItemIntegrations.note,
        groupId: workItemIntegrations.groupId,
      })
      .from(workItemIntegrations)
      .innerJoin(workIntegrations, eq(workIntegrations.id, workItemIntegrations.integrationId))
      .where(inArray(workItemIntegrations.workId, ids))
      .orderBy(asc(workItemIntegrations.position)),
    // every size, smallest first: the meter's steps
    db
      .select({ id: workSizes.id, slug: workSizes.slug, name: workSizes.name })
      .from(workSizes)
      .orderBy(asc(workSizes.position), asc(workSizes.name)),
  ]);
  return {
    industries: byWork(industries),
    features: byWork(features),
    tech: byWork(tech),
    integrations: byWork(integrations),
    sizes,
  };
}

export type Lists = Awaited<ReturnType<typeof cardLists>>;

export function card(w: WorkItem, featured: boolean, l: Lists) {
  const tech = l.tech(w.id);
  const logo = (role: 'platform' | 'built_with'): Logo[] =>
    tech.filter((t) => t.role === role).map((t) => ({ slug: t.slug, name: t.name, logo: t.logo }));
  const size = sizeOf(w, l.sizes);
  return {
    slug: w.slug,
    title: w.title,
    tagline: w.tagline,
    summary: w.summary,
    liveUrl: w.liveUrl,
    screenshot: w.screenshotSrc
      ? {
          src: w.screenshotSrc,
          alt: w.screenshotAlt ?? w.title,
          // the size is no longer asked for: kept as null for older sites
          width: null,
          height: null,
        }
      : null,
    theme: w.theme,
    size: size ? { from: size.from.slug, to: size.to.slug } : null,
    // the day the project was added: "Newest" sorts by it (launchedOn is the same day, kept for older sites)
    createdAt: day(w.createdAt),
    launchedOn: day(w.createdAt),
    updatedAt: day(w.updatedAt),
    featured,
    // the card links to /work/<slug> only when its page is published
    hasPage: w.pagePublished,
    industries: l.industries(w.id).map(({ slug, name }): Named => ({ slug, name })),
    // written on the project: the slug is made from the name (for keys and "alike" projects)
    features: l.features(w.id).map(({ name, icon }) => ({ slug: cardSlug(name), name, icon })),
    platforms: logo('platform'),
    builtWith: logo('built_with'),
    integrations: l.integrations(w.id).map(({ slug, name, logo }): Logo => ({ slug, name, logo })),
  };
}

export type WorkCard = ReturnType<typeof card>;

/** The project's size as catalog entries: one size, or from … to (null when none is picked) */
function sizeOf(w: WorkItem, sizes: Lists['sizes']) {
  const find = (id: string | null) => sizes.find((s) => s.id === id);
  const from = find(w.sizeFromId) ?? find(w.sizeToId);
  if (!from) return null;
  const to = find(w.sizeToId) ?? from;
  const named = (s: { slug: string; name: string }) => ({ slug: s.slug, name: s.name });
  return { from: named(from), to: named(to) };
}

/** "AWS, Next.js and React" */
export const andList = (names: string[]) =>
  names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** "Built with AWS, Next.js and React, featuring property listings." from the card; null with no stack */
export function builtWithLine(c: WorkCard) {
  const names = [...c.platforms, ...c.builtWith].map((t) => t.name).slice(0, 3);
  const feature = c.features[0]?.name.toLowerCase();
  return names.length ? `Built with ${andList(names)}${feature ? `, featuring ${feature}` : ''}.` : null;
}

/** "oliverstravels.com" from "https://www.oliverstravels.com/…" */
export const domainOf = (url: string) => {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return url;
  }
};

/** GET /work: every live card of the site, in its order. ?featured=true and ?industry=<slug> filter */
export async function workCards(siteId: string, filter: { featured?: boolean; industry?: string } = {}) {
  const rows = await siteWorks(siteId);
  const lists = await cardLists(rows.map((r) => r.w.id));
  return rows
    .map((r) => card(r.w, r.featured, lists))
    .filter((c) => filter.featured === undefined || c.featured === filter.featured)
    .filter((c) => !filter.industry || c.industries.some((i) => i.slug === filter.industry));
}

/** GET /work/industries: the filter list, each with how many of the site's live projects are in it */
export async function workIndustries(siteId: string) {
  const cards = await workCards(siteId);
  const order = await db
    .select({ slug: workCategories.slug })
    .from(workCategories)
    .where(eq(workCategories.status, 'published'))
    .orderBy(asc(workCategories.position), asc(workCategories.name));
  const counts = new Map<string, Named & { count: number }>();
  for (const c of cards)
    for (const i of c.industries) {
      const cur = counts.get(i.slug) ?? { ...i, count: 0 };
      cur.count += 1;
      counts.set(i.slug, cur);
    }
  return order.flatMap((o) => {
    const x = counts.get(o.slug);
    return x ? [x] : [];
  });
}

/** How many similar projects a page shows */
const SIMILAR = 3;

/**
 * Every project of the site with a page (live, page published, on this site), in its Mappings order, with
 * only what the order, previous / next and "how alike" need: no texts, no images.
 */
async function pageRows(siteId: string) {
  const rows = await db
    .select({ id: workItems.id, slug: workItems.slug })
    .from(m)
    .innerJoin(workItems, eq(workItems.id, m.entityId))
    .where(
      and(
        eq(m.siteId, siteId),
        eq(m.entityType, 'WORK'),
        eq(workItems.status, 'published'),
        eq(workItems.pagePublished, true),
      ),
    )
    .orderBy(asc(m.displayOrder), asc(workItems.sortOrder), asc(workItems.title), asc(workItems.id));
  return rows;
}

/**
 * How alike the other projects are to this one: shared industries count 3, platforms 2, the tools it is
 * built with and its features 1. Read as ids and names only, for every project at once.
 */
async function likenessTo(selfId: string, ids: string[]) {
  const [industries, tech, features] = await Promise.all([
    db
      .select({ workId: workItemCategories.workId, key: workItemCategories.categoryId })
      .from(workItemCategories)
      .where(inArray(workItemCategories.workId, ids)),
    db
      .select({
        workId: workItemTechnologies.workId,
        key: workItemTechnologies.technologyId,
        role: workItemTechnologies.role,
      })
      .from(workItemTechnologies)
      .where(inArray(workItemTechnologies.workId, ids)),
    db
      .select({ workId: workProjectFeatures.workId, key: sql<string>`lower(${workProjectFeatures.name})` })
      .from(workProjectFeatures)
      .where(inArray(workProjectFeatures.workId, ids)),
  ]);
  const keys = new Map<string, Set<string>>();
  const add = (workId: string, key: string) => keys.set(workId, (keys.get(workId) ?? new Set()).add(key));
  for (const r of industries) add(r.workId, `i:${r.key}`);
  for (const r of tech) add(r.workId, `${r.role === 'platform' ? 'p' : 'b'}:${r.key}`);
  for (const r of features) add(r.workId, `f:${r.key}`);
  const weight = { i: 3, p: 2, b: 1, f: 1 } as Record<string, number>;
  const mine = keys.get(selfId) ?? new Set<string>();
  return (id: string) =>
    [...(keys.get(id) ?? [])].reduce((sum, k) => sum + (mine.has(k) ? (weight[k[0]!] ?? 1) : 0), 0);
}

/** A link to another project page: previous / next and the similar cards */
function linkCard(c: WorkCard) {
  return {
    slug: c.slug,
    title: c.title,
    industries: c.industries,
    // its platforms, then what it is built with: the first 3
    platforms: [...c.platforms, ...c.builtWith]
      .filter((x, i, all) => all.findIndex((y) => y.slug === x.slug) === i)
      .slice(0, 3),
    featuredImage: c.screenshot ? { src: c.screenshot.src, alt: c.screenshot.alt } : null,
  };
}

/**
 * GET /work/:slug: one project page; null when it is missing, a draft, its page is not published or it is not
 * on this site. Only what the page shows: the sections in page order, each with its heading as written in
 * the dashboard. Previous, next and similar come only from projects with a page too, and only those few are
 * read in full.
 */
export async function workPage(siteId: string, slug: string) {
  const rows = await pageRows(siteId);
  const index = rows.findIndex((r) => r.slug === slug);
  if (index < 0) return null;
  const selfId = rows[index]!.id;

  const [[w], related, alike] = await Promise.all([
    db.select().from(workItems).where(eq(workItems.id, selfId)),
    db
      .select({ id: workRelated.relatedWorkId })
      .from(workRelated)
      .where(eq(workRelated.workId, selfId))
      .orderBy(asc(workRelated.position)),
    likenessTo(
      selfId,
      rows.map((r) => r.id),
    ),
  ]);
  if (!w) return null;

  // hand-picked first (when they have a page here), then the most alike, up to 3
  const others = rows.filter((r) => r.id !== selfId);
  const picked = related.map((r) => r.id).filter((id) => others.some((o) => o.id === id));
  const similarIds = [
    ...picked,
    ...others
      .filter((o) => !picked.includes(o.id))
      .map((o, order) => ({ id: o.id, score: alike(o.id), order }))
      .sort((a, b) => b.score - a.score || a.order - b.order)
      .map((x) => x.id),
  ].slice(0, SIMILAR);
  const previousId = rows[index - 1]?.id ?? null;
  const nextId = rows[index + 1]?.id ?? null;

  // only this project and the few it links to are read in full
  const linkedIds = [...new Set([...similarIds, previousId, nextId].filter((x): x is string => !!x))];
  const [linkedRows, lists] = await Promise.all([
    linkedIds.length ? db.select().from(workItems).where(inArray(workItems.id, linkedIds)) : [],
    cardLists([selfId, ...linkedIds]),
  ]);
  const self = card(w, false, lists);
  const linked = new Map(linkedRows.map((r) => [r.id, linkCard(card(r, false, lists))]));
  const linkTo = (id: string | null) => (id ? (linked.get(id) ?? null) : null);

  const tech = lists.tech(w.id);
  const integrations = lists.integrations(w.id);
  const [alternatives, groups, gallery, faqs, caseStudies, steps, overviewSlug] = await Promise.all([
    tech.length
      ? db
          .select({
            technologyId: workItemTechnologyAlternatives.technologyId,
            name: workItemTechnologyAlternatives.name,
          })
          .from(workItemTechnologyAlternatives)
          .where(eq(workItemTechnologyAlternatives.workId, w.id))
          .orderBy(asc(workItemTechnologyAlternatives.position))
      : [],
    integrations.length
      ? db
          .select()
          .from(workItemIntegrationGroups)
          .where(eq(workItemIntegrationGroups.workId, w.id))
          .orderBy(asc(workItemIntegrationGroups.position))
      : [],
    db
      .select({ src: workGalleryItems.src, alt: workGalleryItems.alt, caption: workGalleryItems.caption })
      .from(workGalleryItems)
      .where(eq(workGalleryItems.workId, w.id))
      .orderBy(asc(workGalleryItems.position)),
    db
      .select({ question: workFaqs.question, answer: workFaqs.answer })
      .from(workFaqs)
      .where(eq(workFaqs.workId, w.id))
      .orderBy(asc(workFaqs.position)),
    caseStudiesOfWork(siteId, w.id),
    db
      .select({
        icon: workWorkflowSteps.icon,
        title: workWorkflowSteps.title,
        description: workWorkflowSteps.description,
      })
      .from(workWorkflowSteps)
      .where(eq(workWorkflowSteps.workId, w.id))
      .orderBy(asc(workWorkflowSteps.position)),
    liveCaseStudySlug(siteId, w.overviewCaseStudyId),
  ]);

  // the stack, foundation first: platforms, then what it is built with
  const technologies = [...tech]
    .sort((a, b) => Number(a.role === 'built_with') - Number(b.role === 'built_with'))
    .map((t) => ({
      slug: t.slug,
      name: t.name,
      logo: t.logo,
      role: t.role,
      layer: t.layer,
      summary: t.summary,
      whyUsed: t.whyUsed,
      compareNote: t.compareNote,
      alternatives: alternatives.filter((a) => a.technologyId === t.id).map((a) => a.name),
    }));

  // the plugins section: the project's cards in order, each with its plugins (an empty card is left out)
  const tool = (x: (typeof integrations)[number]) => ({
    slug: x.slug,
    name: x.title ?? x.name,
    logo: x.logo,
    note: x.note,
  });
  const pluginGroups = groups
    .map((g) => ({
      slug: cardSlug(g.name),
      stage: g.stage,
      name: g.name,
      description: g.description,
      icon: g.icon,
      items: integrations.filter((x) => x.groupId === g.id).map(tool),
    }))
    .filter((g) => g.items.length);

  // the hero: top of the page, then the facts grid (industries, platforms, size, built with, features)
  const platforms = tech.filter((t) => t.role === 'platform');
  const builtWithTech = tech.filter((t) => t.role === 'built_with');
  const size = sizeOf(w, lists.sizes);
  // built with: the tools of the stack, then the plugins (each once)
  const builtWith = [
    ...builtWithTech.map((t) => ({ slug: t.slug, name: t.name, logo: t.logo, kind: 'technology' as const })),
    ...integrations.map((x) => ({ slug: x.slug, name: x.name, logo: x.logo, kind: 'plugin' as const })),
  ].filter((x, i, all) => all.findIndex((y) => y.kind === x.kind && y.slug === x.slug) === i);
  const featuredImage = self.screenshot ? { src: self.screenshot.src, alt: self.screenshot.alt } : null;
  const heading = (eyebrow: string, title: string, titleAccent: string | null, intro: string | null) => ({
    eyebrow,
    title,
    titleAccent,
    intro,
  });

  return {
    slug: w.slug,
    title: w.title,
    seo: {
      title: w.seoTitle ?? w.title,
      description: w.seoDescription ?? w.summary ?? w.tagline,
      image: featuredImage,
    },
    // the card image: the hero shows it when there are no slider images, and "the finished site" at the end
    featuredImage,
    heroSection: {
      industries: self.industries,
      title: w.title,
      tagline: w.tagline,
      // as written, or "Built with AWS, Next.js and React, featuring property listings."
      text: w.heroText ?? builtWithLine(self),
      caseStudy: overviewSlug ? { slug: overviewSlug, label: w.heroCaseStudyLabel } : null,
      liveSite: w.liveUrl ? { url: w.liveUrl, domain: domainOf(w.liveUrl), label: w.heroLiveLabel } : null,
      // the browser frame's slides: the slider images, or the featured image when there are none
      slides: gallery.length ? gallery : featuredImage ? [{ ...featuredImage, caption: null }] : [],
      facts: {
        industries: {
          label: w.heroIndustriesLabel,
          items: self.industries,
          builtFor: w.tagline ? { label: w.heroBuiltForLabel, text: w.tagline } : null,
        },
        platforms: {
          label: w.heroPlatformsLabel,
          items: self.platforms,
          note: w.heroPlatformNote ?? platforms[0]?.summary ?? null,
          theme: w.theme ? { label: w.heroThemeLabel, value: w.theme } : null,
        },
        size: size
          ? {
              label: w.heroSizeLabel,
              from: size.from,
              to: size.to,
              // the meter: every size in order, smallest first
              scale: lists.sizes.map((s) => ({ slug: s.slug, name: s.name })),
            }
          : null,
        builtWith: {
          label: w.heroBuiltWithLabel,
          items: builtWith,
          total: builtWith.length,
          seeAllLabel: w.heroSeeAllLabel,
        },
        features: { label: w.heroFeaturesLabel, items: self.features },
      },
    },
    overviewSection: {
      eyebrow: w.overviewEyebrow,
      title: w.overviewTitle,
      titleAccent: w.overviewTitleAccent,
      text: w.overviewText,
      // the button: only when its case study is live on this site
      caseStudy: overviewSlug ? { slug: overviewSlug, label: w.overviewCaseStudyLabel } : null,
      scope: { label: w.overviewScopeLabel, linkLabel: w.overviewScopeLinkLabel },
    },
    workflowSection: {
      ...heading(w.workflowEyebrow, w.workflowTitle, w.workflowTitleAccent, w.workflowIntro),
      steps,
    },
    stackSection: {
      ...heading(w.stackEyebrow, w.stackTitle, w.stackTitleAccent, w.stackIntro),
      items: technologies,
    },
    pluginSection: {
      ...heading(w.pluginsEyebrow, w.pluginsTitle, w.pluginsTitleAccent, w.pluginsIntro),
      groups: pluginGroups,
    },
    faqSection: { ...faqSection(w), items: faqs },
    caseStudies,
    previous: linkTo(previousId),
    next: linkTo(nextId),
    similar: similarIds.map(linkTo).filter((x) => x !== null),
  };
}

/** The FAQ section's heading and "Still have questions?" card, as the admin wrote them */
function faqSection(w: WorkItem) {
  return {
    eyebrow: w.faqEyebrow,
    title: w.faqTitle,
    titleAccent: w.faqTitleAccent,
    intro: w.faqIntro,
    cta: {
      avatar: w.faqCtaAvatarSrc ? { src: w.faqCtaAvatarSrc, alt: w.faqCtaAvatarAlt ?? '' } : null,
      title: w.faqCtaTitle,
      text: w.faqCtaText,
      button: { label: w.faqCtaButtonLabel, href: w.faqCtaButtonHref },
      link: w.faqCtaLinkHref ? { label: w.faqCtaLinkLabel, href: w.faqCtaLinkHref } : null,
    },
  };
}

/** A card's name as a slug ("Email, CRM & partners" → "email-crm-partners"), for the page's anchors */
const cardSlug = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'tools';
