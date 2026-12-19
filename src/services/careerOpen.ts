import { and, eq, exists, or, sql, type SQL } from 'drizzle-orm';
import { db } from '../config/db';
import { careerJobs, careerJobSites } from '../db/schema';

/*
 * The one rule for "this job is open on this website". The job board, the job page and the application
 * POST all use it, so a job can never be listed but refuse applications, or the other way round.
 *
 *   published, AND its closing day is today or later in UTC (or it has none), AND the site shows it
 *
 * A job whose time is over stays on the website for a while, marked closed (jobShownOn): it can be read,
 * not applied to. One HR closed by hand leaves at once.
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

/** How long a job whose time is over is still shown, as closed */
export const CLOSED_SHOWN_DAYS = 30;

/** Its closing day has passed: not closed yet by the 15-minute job, or closed by it */
export const jobTimeOver: SQL = and(
  or(
    eq(careerJobs.status, 'published'),
    and(eq(careerJobs.status, 'closed'), eq(careerJobs.closedReason, 'expired')),
  ),
  sql`${careerJobs.closesAt} < ${utcToday}`,
)!;

/** Days left to apply: 0 on the last day and after it, null with no closing day */
export const daysLeft = (closesAt: string | null) =>
  closesAt === null
    ? null
    : Math.max(0, Math.round((Date.parse(closesAt) - Date.parse(utcTodayString())) / 86_400_000));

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

/** On this website: open, or its time was over in the last CLOSED_SHOWN_DAYS days */
export const jobShownOn = (siteId: string): SQL =>
  and(
    or(jobIsOpen, and(jobTimeOver, sql`${careerJobs.closesAt} >= ${utcToday} - ${CLOSED_SHOWN_DAYS}::int`)),
    jobOnSite(siteId),
  )!;
