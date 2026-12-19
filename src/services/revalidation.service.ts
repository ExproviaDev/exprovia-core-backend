import { and, eq, inArray, or, type SQL } from 'drizzle-orm';
import { db } from '../config/db';
import {
  careerJobSites,
  careerFormSettings,
  caseStudies,
  contentSiteMappings,
  revalidationLogs,
  services,
  sites,
  solutionRelated,
  solutionServices,
  solutions,
  insights,
  workItems,
  reviews,
  workItemCategories,
  insightRelated,
  type EntityType,
  type Site,
} from '../db/schema';
import { cache } from './cache.service';

/**
 * Which websites must refresh which cache tags.
 * The tags are the ones the frontend passes to apiClient (its src/services/contentService.ts):
 *   "service-pages", "service-page:<slug>", "service-categories", "bootstrap", "case-studies" …
 * The website calls revalidateTag(tag) for each one.
 */
export type RevalTarget = { siteIds: string[]; tags: string[] };
export type RevalResult = {
  siteId: string;
  ok: boolean;
  statusCode: number | null;
  error: string | null;
  durationMs: number;
};

const TIMEOUT_MS = 5000;

/** Every tag the frontend knows: "refresh the whole site" (menu change, bulk attach, manual refresh) */
export const ALL_TAGS = [
  'bootstrap',
  'services',
  'service-categories',
  'service-pages',
  'lead-form-options',
  'case-studies',
  'solution-groups',
  'solution-pages',
  'insights',
  'insight-categories',
  'home-insights',
  'work',
  'work-categories',
  'reviews',
];

/** The careers pages of a website. Only sent to the websites that have careers (see allTagsFor) */
export const CAREER_TAGS = ['careers', 'career-jobs'];

/** The websites with careers: a saved application form, or a job on its list */
export async function careerSiteIds(): Promise<string[]> {
  const [forms, jobs] = await Promise.all([
    db.select({ siteId: careerFormSettings.siteId }).from(careerFormSettings),
    db.selectDistinct({ siteId: careerJobSites.siteId }).from(careerJobSites),
  ]);
  return [...new Set([...forms, ...jobs].map((r) => r.siteId))];
}

/** "Refresh the whole site" for this website */
export const allTagsFor = async (siteId: string) =>
  (await careerSiteIds()).includes(siteId) ? [...ALL_TAGS, ...CAREER_TAGS] : ALL_TAGS;

/** The solution lists: menu, /solutions and the page index */
export const SOLUTION_LIST_TAGS = ['solution-groups', 'solution-pages', 'bootstrap'];
const solutionPageTag = (slug: string) => `solution-page:${slug}`;

/** The sites that show any of these solutions, and those pages' tags */
async function solutionPagesTarget(ids: string[], listTags: string[]): Promise<RevalTarget> {
  if (!ids.length) return { siteIds: [], tags: [] };
  const rows = await db
    .select({ slug: solutions.slug, siteId: contentSiteMappings.siteId })
    .from(solutions)
    .leftJoin(
      contentSiteMappings,
      and(eq(contentSiteMappings.entityType, 'SOLUTION'), eq(contentSiteMappings.entityId, solutions.id)),
    )
    .where(inArray(solutions.id, ids));
  return {
    siteIds: [...new Set(rows.flatMap((r) => (r.siteId ? [r.siteId] : [])))],
    tags: [...listTags, ...new Set(rows.map((r) => solutionPageTag(r.slug)))],
  };
}

/** The service lists: home cards, /services blocks, mega menu, footer and the page index */
export const SERVICE_LIST_TAGS = [
  'bootstrap',
  'services',
  'service-categories',
  'service-pages',
  'lead-form-options',
];

/** One service page, plus the lists it shows up in */
export const serviceTags = (slug: string) => [...SERVICE_LIST_TAGS, `service-page:${slug}`];

/** The frontend cache tags that go stale when this entity changes */
export async function tagsForEntity(type: EntityType, id: string): Promise<string[]> {
  // the carousel, /reviews and its summary all use the one "reviews" tag
  if (type === 'REVIEW') return ['reviews'];
  if (type === 'WORK') {
    const [w] = await db.select({ slug: workItems.slug }).from(workItems).where(eq(workItems.id, id));
    return w ? ['work', `work:${w.slug}`] : ['work'];
  }
  if (type === 'SERVICE') {
    const [s] = await db.select({ slug: services.slug }).from(services).where(eq(services.id, id));
    return s ? serviceTags(s.slug) : SERVICE_LIST_TAGS;
  }
  if (type === 'SERVICE_CATEGORY') return (await Revalidation.collectCategory(id)).tags;
  if (type === 'SOLUTION') return (await Revalidation.collectSolution(id)).tags;
  if (type === 'SOLUTION_GROUP') return (await Revalidation.collectSolutionGroup(id)).tags;
  if (type === 'INSIGHT') return (await Revalidation.collectInsight(id)).tags;
  const [cs] = await db.select({ slug: caseStudies.slug }).from(caseStudies).where(eq(caseStudies.id, id));
  return cs ? ['case-studies', `case-study:${cs.slug}`] : ['case-studies'];
}

/** POST the tags to one website's revalidate endpoint and log the result. Never throws. */
async function callSite(site: Site, tags: string[], reason: string): Promise<RevalResult> {
  const started = Date.now();
  let statusCode: number | null = null;
  let error: string | null = null;
  if (!site.revalidationUrl || !site.revalidationSecret) {
    error = 'revalidationUrl not configured';
  } else {
    try {
      const res = await fetch(site.revalidationUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          // the frontend reads the Bearer token; x-revalidation-secret stays for older receivers
          Authorization: `Bearer ${site.revalidationSecret}`,
          'x-revalidation-secret': site.revalidationSecret,
        },
        body: JSON.stringify({ tags }),
        signal: AbortSignal.timeout(TIMEOUT_MS), // a slow website must not hold the request forever
        // never follow: a redirect would carry x-revalidation-secret to whatever host it names
        redirect: 'manual',
      });
      statusCode = res.status;
      if (res.status >= 300 && res.status < 400)
        error = `HTTP ${res.status}: redirected, not followed. Set the revalidation URL to the final address`;
      else if (!res.ok) error = `HTTP ${res.status}`;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }
  const result: RevalResult = {
    siteId: site.id,
    ok: !error,
    statusCode,
    error,
    durationMs: Date.now() - started,
  };
  // the log's `paths` column holds the tags that were sent
  await db.insert(revalidationLogs).values({ ...result, reason, paths: tags });
  if (error) console.warn(`[revalidate] ${site.slug} failed: ${error}`);
  return result;
}

/** insight:{slug} of each matching article, plus the given list tags; on the sites that show them */
async function insightTarget(where: SQL | undefined, listTags: string[]): Promise<RevalTarget> {
  const rows = await db
    .select({ slug: insights.slug, siteId: contentSiteMappings.siteId })
    .from(insights)
    .leftJoin(
      contentSiteMappings,
      and(eq(contentSiteMappings.entityType, 'INSIGHT'), eq(contentSiteMappings.entityId, insights.id)),
    )
    .where(where);
  return {
    siteIds: [...new Set(rows.flatMap((r) => (r.siteId ? [r.siteId] : [])))],
    tags: [...listTags, ...new Set(rows.map((r) => 'insight:' + r.slug))],
  };
}

export const Revalidation = {
  /** Where the entity is mapped now, and its tags. Call it before AND after a change (a slug may change). */
  async collect(type: EntityType, id: string): Promise<RevalTarget> {
    const [rows, tags] = await Promise.all([
      db
        .select({ siteId: contentSiteMappings.siteId })
        .from(contentSiteMappings)
        .where(and(eq(contentSiteMappings.entityType, type), eq(contentSiteMappings.entityId, id))),
      tagsForEntity(type, id),
    ]);
    const own = { siteIds: rows.map((r) => r.siteId), tags };
    // a service card shows on the solution pages that list it
    if (type === 'SERVICE') return Revalidation.merge(own, await Revalidation.collectServiceSolutions(id));
    // a review shows its Work item's title
    if (type === 'WORK') return Revalidation.merge(own, await Revalidation.collectWorkReviews(id));
    // a case study fills the case study panel of the service pages that chose it
    // and its project's Work page lists it
    if (type === 'CASE_STUDY')
      return Revalidation.merge(
        own,
        await Revalidation.collectCaseStudyServices(id),
        await Revalidation.collectCaseStudyWork(id),
      );
    return own;
  },

  /**
   * A solution page: the sites that show it, its tag, the lists, and the pages that list it
   * as related (they show its name). Call before AND after a change (slug or sites may change).
   */
  async collectSolution(id: string): Promise<RevalTarget> {
    const relatedBy = await db
      .select({ id: solutionRelated.solutionId })
      .from(solutionRelated)
      .where(eq(solutionRelated.relatedId, id));
    return solutionPagesTarget([id, ...relatedBy.map((r) => r.id)], SOLUTION_LIST_TAGS);
  },

  /**
   * An article: the list and its page, the pages of articles that list it as related, and the category
   * filter (it only lists categories with an article on the site); on the sites that show any of them.
   * Collect before and after a change (a new slug, site, status or category refreshes both).
   */
  async collectInsight(id: string): Promise<RevalTarget> {
    const relatedBy = await db
      .select({ id: insightRelated.insightId })
      .from(insightRelated)
      .where(eq(insightRelated.relatedId, id));
    return insightTarget(inArray(insights.id, [id, ...relatedBy.map((r) => r.id)]), [
      'insights',
      'insight-categories',
      'home-insights',
    ]);
  },

  /** A category's label or colour: the category list, and its articles' cards and pages */
  async collectInsightCategory(id: string): Promise<RevalTarget> {
    return insightTarget(eq(insights.categoryId, id), ['insight-categories', 'insights', 'home-insights']);
  },

  /** Categories are global, so every active site's category list must refresh */
  async collectInsightCategories(): Promise<RevalTarget> {
    const rows = await db.select({ siteId: sites.id }).from(sites).where(eq(sites.isActive, true));
    return { siteIds: rows.map((r) => r.siteId), tags: ['insight-categories'] };
  },

  async collectWorkCategory(id: string): Promise<RevalTarget> {
    const rows = await db
      .select({ siteId: contentSiteMappings.siteId })
      .from(workItemCategories)
      .innerJoin(
        contentSiteMappings,
        and(
          eq(contentSiteMappings.entityType, 'WORK'),
          eq(contentSiteMappings.entityId, workItemCategories.workId),
        ),
      )
      .where(eq(workItemCategories.categoryId, id));
    return { siteIds: [...new Set(rows.map((x) => x.siteId))], tags: ['work', 'work-categories'] };
  },

  /** A group: the sites that show it or any of its solutions, the lists, and all its pages (badge, tone) */
  async collectSolutionGroup(groupId: string): Promise<RevalTarget> {
    const [mine, groupSites] = await Promise.all([
      db.select({ id: solutions.id }).from(solutions).where(eq(solutions.groupId, groupId)),
      db
        .select({ siteId: contentSiteMappings.siteId })
        .from(contentSiteMappings)
        .where(
          and(
            eq(contentSiteMappings.entityType, 'SOLUTION_GROUP'),
            eq(contentSiteMappings.entityId, groupId),
          ),
        ),
    ]);
    const pages = await solutionPagesTarget(
      mine.map((s) => s.id),
      SOLUTION_LIST_TAGS,
    );
    return Revalidation.merge({ siteIds: groupSites.map((g) => g.siteId), tags: SOLUTION_LIST_TAGS }, pages);
  },

  /** The solution pages that list this service (its card, or its slug in serviceIds) */
  async collectServiceSolutions(serviceId: string): Promise<RevalTarget> {
    const rows = await db
      .select({ id: solutionServices.solutionId })
      .from(solutionServices)
      .where(eq(solutionServices.serviceId, serviceId));
    return solutionPagesTarget(
      rows.map((r) => r.id),
      [],
    );
  },

  /**
   * Projects whose catalog entry (feature, technology, plugin, stage) changed: every site that shows one
   * refreshes the list and those pages. Each Work fetch also carries the "work" tag, so the similar,
   * previous and next cards on other project pages refresh too.
   */
  async collectWorks(workIds: string[]): Promise<RevalTarget> {
    if (!workIds.length) return { siteIds: [], tags: [] };
    const rows = await db
      .select({ siteId: contentSiteMappings.siteId, slug: workItems.slug })
      .from(workItems)
      .innerJoin(
        contentSiteMappings,
        and(eq(contentSiteMappings.entityType, 'WORK'), eq(contentSiteMappings.entityId, workItems.id)),
      )
      .where(and(inArray(workItems.id, workIds), eq(workItems.status, 'published')));
    return {
      siteIds: [...new Set(rows.map((r) => r.siteId))],
      tags: rows.length ? ['work', ...new Set(rows.map((r) => `work:${r.slug}`))] : [],
    };
  },

  /** The Work page of the project this case study is about (it lists the case study) */
  async collectCaseStudyWork(caseStudyId: string): Promise<RevalTarget> {
    const rows = await db
      .selectDistinct({ siteId: contentSiteMappings.siteId, slug: workItems.slug })
      .from(caseStudies)
      // its own project, and any project whose overview button links to it
      .innerJoin(
        workItems,
        or(eq(workItems.id, caseStudies.workId), eq(workItems.overviewCaseStudyId, caseStudies.id)),
      )
      .innerJoin(
        contentSiteMappings,
        and(eq(contentSiteMappings.entityType, 'WORK'), eq(contentSiteMappings.entityId, workItems.id)),
      )
      .where(eq(caseStudies.id, caseStudyId));
    return {
      siteIds: [...new Set(rows.map((r) => r.siteId))],
      tags: [...new Set(rows.map((r) => `work:${r.slug}`))],
    };
  },

  /** The reviews that name this Work item: the sites that show them refresh their reviews */
  async collectWorkReviews(workId: string): Promise<RevalTarget> {
    const rows = await db
      .selectDistinct({ siteId: contentSiteMappings.siteId })
      .from(reviews)
      .innerJoin(
        contentSiteMappings,
        and(eq(contentSiteMappings.entityType, 'REVIEW'), eq(contentSiteMappings.entityId, reviews.id)),
      )
      .where(eq(reviews.workId, workId));
    return { siteIds: rows.map((r) => r.siteId), tags: rows.length ? ['reviews'] : [] };
  },

  /** The service pages whose case study panel shows this case study, on the sites that show them */
  async collectCaseStudyServices(caseStudyId: string): Promise<RevalTarget> {
    const rows = await db
      .selectDistinct({ siteId: contentSiteMappings.siteId, slug: services.slug })
      .from(services)
      .innerJoin(
        contentSiteMappings,
        and(eq(contentSiteMappings.entityType, 'SERVICE'), eq(contentSiteMappings.entityId, services.id)),
      )
      .where(eq(services.proofCaseStudyId, caseStudyId));
    return {
      siteIds: [...new Set(rows.map((r) => r.siteId))],
      tags: [...new Set(rows.map((r) => `service-page:${r.slug}`))],
    };
  },

  /**
   * The sites that show the category itself (its own SERVICE_CATEGORY mapping: it is listed even
   * with no services there) or any of its services must refresh their lists and those service pages
   */
  async collectCategory(categoryId: string): Promise<RevalTarget> {
    const [rows, own] = await Promise.all([
      db
        .selectDistinct({ siteId: contentSiteMappings.siteId, slug: services.slug })
        .from(contentSiteMappings)
        .innerJoin(services, eq(services.id, contentSiteMappings.entityId))
        .where(and(eq(contentSiteMappings.entityType, 'SERVICE'), eq(services.categoryId, categoryId))),
      db
        .select({ siteId: contentSiteMappings.siteId })
        .from(contentSiteMappings)
        .where(
          and(
            eq(contentSiteMappings.entityType, 'SERVICE_CATEGORY'),
            eq(contentSiteMappings.entityId, categoryId),
          ),
        ),
    ]);
    return {
      siteIds: [...new Set([...rows, ...own].map((r) => r.siteId))],
      tags: [...SERVICE_LIST_TAGS, ...new Set(rows.map((r) => `service-page:${r.slug}`))],
    };
  },

  merge(...targets: RevalTarget[]): RevalTarget {
    return {
      siteIds: [...new Set(targets.flatMap((t) => t.siteIds))],
      tags: [...new Set(targets.flatMap((t) => t.tags))],
    };
  },

  /** Fire-and-forget: the admin response does not wait for the websites */
  dispatch(target: RevalTarget, reason: string) {
    if (!target.siteIds.length || !target.tags.length) return;
    void Revalidation.run(target, reason).catch((err) => console.error('[revalidate]', reason, err));
  },

  /** Clear the sites' cache, then call each active site's webhook. The manual endpoint awaits this. */
  async run(target: RevalTarget, reason: string): Promise<RevalResult[]> {
    const siteIds = [...new Set(target.siteIds)];
    const tags = [...new Set(target.tags)];
    if (!siteIds.length || !tags.length) return [];
    await Promise.all(
      // the careers answers have their own prefix (careerCache.ts)
      siteIds.flatMap((id) => [cache.delByPrefix(`site:${id}:`), cache.delByPrefix(`careers:${id}:`)]),
    );
    const targets = await db
      .select()
      .from(sites)
      .where(and(inArray(sites.id, siteIds), eq(sites.isActive, true)));
    const settled = await Promise.allSettled(targets.map((s) => callSite(s, tags, reason)));
    return settled.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  },
};
