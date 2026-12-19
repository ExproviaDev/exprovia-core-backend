import { and, eq, inArray, or } from 'drizzle-orm';
import { db } from '../config/db';
import { careerJobs, careerJobSites } from '../db/schema';
import { clearCareersCache } from './careerCache';
import { careerSiteIds, CAREER_TAGS, Revalidation, type RevalTarget } from './revalidation.service';

/*
 * What a careers change refreshes on the websites:
 *   careers            the departments and the hero numbers
 *   career-jobs        everything that shows a job (the website puts it on every job fetch too)
 *   career-job:<slug>  one job page
 * Applications change nothing a website shows.
 */

const NOTHING: RevalTarget = { siteIds: [], tags: [] };

/**
 * These jobs and the websites that show them. Call it before AND after a change (slug, status and
 * websites may change) and merge. Only a job a website can show refreshes anything: a published one, or
 * one closed by its closing day (shown as closed for a while).
 */
export async function careerJobTarget(ids: string[]): Promise<RevalTarget> {
  if (!ids.length) return NOTHING;
  const rows = await db
    .select({ slug: careerJobs.slug, siteId: careerJobSites.siteId })
    .from(careerJobs)
    .innerJoin(careerJobSites, eq(careerJobSites.jobId, careerJobs.id))
    .where(
      and(
        inArray(careerJobs.id, ids),
        or(
          eq(careerJobs.status, 'published'),
          and(eq(careerJobs.status, 'closed'), eq(careerJobs.closedReason, 'expired')),
        ),
      ),
    );
  if (!rows.length) return NOTHING;
  return Revalidation.merge({
    siteIds: rows.map((r) => r.siteId),
    tags: [...CAREER_TAGS, ...rows.map((r) => `career-job:${r.slug}`)],
  });
}

/** After a saved change: our own cache first, then the websites (the answer does not wait for them) */
export async function refreshCareers(reason: string, ...targets: RevalTarget[]) {
  await clearCareersCache();
  Revalidation.dispatch(Revalidation.merge(...targets), reason);
}

/** Departments are shared by every website with careers, and their labels are on the job cards */
export const refreshDepartments = async (reason: string) =>
  refreshCareers(reason, { siteIds: await careerSiteIds(), tags: CAREER_TAGS });
