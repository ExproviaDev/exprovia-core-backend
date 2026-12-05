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
 * Which websites must refresh which paths.
 * Path rules (agreed with the frontend):
 *   "/services/cloud-architecture" → revalidatePath(path)
 *   "*"                            → the whole site (revalidatePath('/', 'layout')), e.g. after a menu change
 */
export type RevalTarget = { siteIds: string[]; paths: string[] };
export type RevalResult = {
  siteId: string;
  ok: boolean;
  statusCode: number | null;
  error: string | null;
  durationMs: number;
};

const TIMEOUT_MS = 5000;

/** The frontend paths that go stale when this entity changes */
export async function pathsForEntity(type: EntityType, id: string): Promise<string[]> {
  if (type === 'SERVICE') {
    const [s] = await db.select({ slug: services.slug }).from(services).where(eq(services.id, id));
    return s ? ['/', '/services', `/services/${s.slug}`] : ['/', '/services'];
  }
  if (type === 'LOCATION') {
    const [l] = await db
      .select({ slug: locationPages.fullSlug })
      .from(locationPages)
      .where(eq(locationPages.id, id));
    return l ? ['/locations', `/locations/${l.slug}`] : ['/locations'];
  }
  const [cs] = await db.select({ slug: caseStudies.slug }).from(caseStudies).where(eq(caseStudies.id, id));
  return cs ? ['/', '/case-studies', `/case-studies/${cs.slug}`] : ['/', '/case-studies'];
}

/** POST the paths to one website's revalidate endpoint and log the result. Never throws. */
async function callSite(site: Site, paths: string[], reason: string): Promise<RevalResult> {
  const started = Date.now();
  let statusCode: number | null = null;
  let error: string | null = null;
  if (!site.revalidationUrl || !site.revalidationSecret) {
    error = 'revalidationUrl not configured';
  } else {
    try {
      const res = await fetch(site.revalidationUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-revalidation-secret': site.revalidationSecret },
        body: JSON.stringify({ paths }),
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
  await db.insert(revalidationLogs).values({ ...result, reason, paths });
  if (error) console.warn(`[revalidate] ${site.slug} failed: ${error}`);
  return result;
}

export const Revalidation = {
  /** Where the entity is mapped now, and its paths. Call it before AND after a change (a slug may change). */
  async collect(type: EntityType, id: string): Promise<RevalTarget> {
    const [rows, paths] = await Promise.all([
      db
        .select({ siteId: contentSiteMappings.siteId })
        .from(contentSiteMappings)
        .where(and(eq(contentSiteMappings.entityType, type), eq(contentSiteMappings.entityId, id))),
      pathsForEntity(type, id),
    ]);
    return { siteIds: rows.map((r) => r.siteId), paths };
  },

  merge(...targets: RevalTarget[]): RevalTarget {
    return {
      siteIds: [...new Set(targets.flatMap((t) => t.siteIds))],
      paths: [...new Set(targets.flatMap((t) => t.paths))],
    };
  },

  /** Fire-and-forget: the admin response does not wait for the websites */
  dispatch(target: RevalTarget, reason: string) {
    if (!target.siteIds.length) return;
    void Revalidation.run(target, reason).catch((err) => console.error('[revalidate]', reason, err));
  },

  /** Clear the sites' cache, then call each active site's webhook. The manual endpoint awaits this. */
  async run(target: RevalTarget, reason: string): Promise<RevalResult[]> {
    const siteIds = [...new Set(target.siteIds)];
    const paths = [...new Set(target.paths)];
    if (!siteIds.length) return [];
    await Promise.all(siteIds.map((id) => cache.delByPrefix(`site:${id}:`)));
    const targets = await db
      .select()
      .from(sites)
      .where(and(inArray(sites.id, siteIds), eq(sites.isActive, true)));
    const settled = await Promise.allSettled(targets.map((s) => callSite(s, paths, reason)));
    return settled.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  },
};
