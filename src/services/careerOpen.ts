import { and, eq, exists, sql, type SQL } from 'drizzle-orm';
import { db } from '../config/db';
import { careerJobs, careerJobSites } from '../db/schema';

/*
 * The one rule for "this job is open on this website". The job board, the job page and the application
 * POST all use it, so a job can never be listed but refuse applications, or the other way round.
 *
 *   published, AND its closing day is today or later in UTC (or it has none), AND the site shows it
 *
 * The day is taken in UTC whatever the database's time zone is: a job is open through its closing day.
 */

/** Today in UTC, as Postgres sees it */
export const utcToday = sql`(now() AT TIME ZONE 'utc')::date`;

/** Today in UTC as YYYY-MM-DD, for cache keys (a list cached yesterday must not be served today) */
export const utcTodayString = () => new Date().toISOString().slice(0, 10);

/** Published and not past its closing day */
export const jobIsOpen: SQL = and(
  eq(careerJobs.status, 'published'),
  sql`(${careerJobs.closesAt} IS NULL OR ${careerJobs.closesAt} >= ${utcToday})`,
)!;

/** On this website (its Websites tab) */
export const jobOnSite = (siteId: string): SQL =>
  exists(
    db
      .select({ one: sql`1` })
      .from(careerJobSites)
      .where(and(eq(careerJobSites.jobId, careerJobs.id), eq(careerJobSites.siteId, siteId))),
  );

/** Open, and on this website */
export const jobOpenOn = (siteId: string): SQL => and(jobIsOpen, jobOnSite(siteId))!;
