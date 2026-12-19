import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../config/db';
import { careerJobs, careerJobSites } from '../db/schema';
import { clearCareersCache } from './careerCache';
import { careerSiteIds, CAREER_TAGS, Revalidation, type RevalTarget } from './revalidation.service';

/*
 * What a careers change refreshes on the websites:
 *   careers            the careers page, the application form, the departments, the hero counts
 *   career-jobs        everything that shows a job (the website puts it on every job fetch too)
 *   career-job:<slug>  one job page
 * Applications change nothing a website shows.
 */

const NOTHING: RevalTarget = { siteIds: [], tags: [] };

/**
 * These jobs and the websites that show them. Call it before AND after a change (slug, status and
 * websites may change) and merge: a job that is not published either time refreshes nothing.
 * closed: for jobs that were just closed, so are not published any more.
 */
export async function careerJobTarget(ids: string[], closed = false): Promise<RevalTarget> {
  if (!ids.length) return NOTHING;
  const rows = await db
    .select({ slug: careerJobs.slug, siteId: careerJobSites.siteId })
    .from(careerJobs)
    .innerJoin(careerJobSites, eq(careerJobSites.jobId, careerJobs.id))
    .where(and(inArray(careerJobs.id, ids), closed ? undefined : eq(careerJobs.status, 'published')));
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

/** A website's careers page or application form */
export const refreshCareerPage = (siteId: string, reason: string) =>
  refreshCareers(reason, { siteIds: [siteId], tags: ['careers'] });

/** Departments are shared by every website with careers, and their labels are on the job cards */
export const refreshDepartments = async (reason: string) =>
  refreshCareers(reason, { siteIds: await careerSiteIds(), tags: CAREER_TAGS });
