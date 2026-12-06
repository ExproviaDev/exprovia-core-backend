import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../config/db';
import {
  caseStudies,
  contentSiteMappings,
  locationPages,
  revalidationLogs,
  services,
  sites,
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
  'locations',
  'case-studies',
  'solution-pages',
];

/** The service lists: home cards, /services blocks, mega menu, footer and the page index */
export const SERVICE_LIST_TAGS = ['bootstrap', 'services', 'service-categories', 'service-pages'];

/** One service page, plus the lists it shows up in */
export const serviceTags = (slug: string) => [...SERVICE_LIST_TAGS, `service-page:${slug}`];

/** The frontend cache tags that go stale when this entity changes */
export async function tagsForEntity(type: EntityType, id: string): Promise<string[]> {
  if (type === 'SERVICE') {
    const [s] = await db.select({ slug: services.slug }).from(services).where(eq(services.id, id));
    return s ? serviceTags(s.slug) : SERVICE_LIST_TAGS;
  }
  if (type === 'SERVICE_CATEGORY') return (await Revalidation.collectCategory(id)).tags;
  if (type === 'LOCATION') {
    const [l] = await db
      .select({ slug: locationPages.fullSlug })
      .from(locationPages)
      .where(eq(locationPages.id, id));
    return l ? ['locations', `location:${l.slug}`] : ['locations'];
  }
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
      });
      statusCode = res.status;
      if (!res.ok) error = `HTTP ${res.status}`;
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
    return { siteIds: rows.map((r) => r.siteId), tags };
  },

  /** The sites that show any of the category's services must refresh their lists and those service pages */
  async collectCategory(categoryId: string): Promise<RevalTarget> {
    const rows = await db
      .selectDistinct({ siteId: contentSiteMappings.siteId, slug: services.slug })
      .from(contentSiteMappings)
      .innerJoin(services, eq(services.id, contentSiteMappings.entityId))
      .where(and(eq(contentSiteMappings.entityType, 'SERVICE'), eq(services.categoryId, categoryId)));
    return {
      siteIds: [...new Set(rows.map((r) => r.siteId))],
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
    await Promise.all(siteIds.map((id) => cache.delByPrefix(`site:${id}:`)));
    const targets = await db
      .select()
      .from(sites)
      .where(and(inArray(sites.id, siteIds), eq(sites.isActive, true)));
    const settled = await Promise.allSettled(targets.map((s) => callSite(s, tags, reason)));
    return settled.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  },
};
