import { and, asc, count, countDistinct, desc, eq, exists, ilike, ne, or, sql, type SQL } from 'drizzle-orm';
import { db } from '../config/db';
import { careerDepartments, careerJobs, careerJobSkills } from '../db/schema';
import { encodeCursor } from '../lib/cursor';
import { likePattern } from '../lib/pagination';
import type { CareerJobSort, PublicJobsQuery } from '../validators/career.validator';
import { jobOpenOn, jobShownOn, jobTimeOver } from './careerOpen';
import { cardLists, jobCard, jobDetail } from './careerJobPage.service';

/*
 * The website's job board, done on the server: the open jobs of this website (with ?closed=true the ones
 * whose time is over too, always after the open ones), filtered,
 * searched and sorted here, a page at a time after ?cursor=.
 */

/**
 * ?sort=: the key to order by, as SQL of one type (the cursor holds its text), and the direction. The
 * id breaks ties the same way. A published job always has a posted day, the fallback is defensive; a
 * job with no closing day comes last in "closing".
 */
const postedKey = sql`coalesce(${careerJobs.postedAt}, ${careerJobs.createdAt}::date)`;
const SORT: Record<CareerJobSort, { key: SQL; type: SQL; desc: boolean }> = {
  newest: { key: postedKey, type: sql`date`, desc: true },
  oldest: { key: postedKey, type: sql`date`, desc: false },
  closing: { key: sql`coalesce(${careerJobs.closesAt}, '9999-12-31'::date)`, type: sql`date`, desc: false },
  title: { key: sql`lower(${careerJobs.title})`, type: sql`text`, desc: false },
};

/** ?q=: the title, or one of its skills */
const search = (q: string): SQL => {
  const like = likePattern(q);
  return or(
    ilike(careerJobs.title, like),
    exists(
      db
        .select({ one: sql`1` })
        .from(careerJobSkills)
        .where(and(eq(careerJobSkills.jobId, careerJobs.id), ilike(careerJobSkills.text, like))),
    ),
  )!;
};

/** GET /careers/jobs: one page of cards, how many match in all, and the cursor of the next page */
export async function jobBoardPage(siteId: string, q: PublicJobsQuery) {
  const conds: SQL[] = [q.closed ? jobShownOn(siteId) : jobOpenOn(siteId)];
  if (q.department)
    conds.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(careerDepartments)
          .where(
            and(eq(careerDepartments.id, careerJobs.departmentId), eq(careerDepartments.slug, q.department)),
          ),
      ),
    );
  if (q.workplace) conds.push(eq(careerJobs.workplace, q.workplace));
  if (q.employment) conds.push(eq(careerJobs.employment, q.employment));
  if (q.q) conds.push(search(q.q));
  if (q.exclude) conds.push(ne(careerJobs.slug, q.exclude));
  const where = and(...conds);
  const { key, type, desc: down } = SORT[q.sort];
  const dir = down ? desc : asc;
  const over = sql<boolean>`coalesce(${jobTimeOver}, false)`;
  const further = q.cursor
    ? sql`(${key}, ${careerJobs.id}) ${down ? sql`<` : sql`>`} (${q.cursor.key}::${type}, ${q.cursor.id}::uuid)`
    : undefined;
  // after an open job: the open ones further on, then every closed one
  const after = q.cursor ? (q.cursor.closed ? and(over, further) : or(over, further)) : undefined;

  const [rows, [total]] = await Promise.all([
    db
      .select({ job: careerJobs, key: sql<string>`(${key})::text`, over })
      .from(careerJobs)
      .where(and(where, after))
      .orderBy(asc(over), dir(key), dir(careerJobs.id))
      .limit(q.limit + 1),
    db.select({ total: count() }).from(careerJobs).where(where),
  ]);
  const page = rows.slice(0, q.limit);
  const last = page.at(-1);
  const lists = await cardLists(page.map((r) => r.job.id));
  return {
    items: page.map((r) => jobCard(r.job, lists)),
    nextCursor:
      rows.length > q.limit && last ? encodeCursor([q.sort, last.key, last.job.id, last.over ? 1 : 0]) : null,
    total: Number(total?.total ?? 0),
  };
}

/** GET /careers/stats: open jobs, the departments hiring, and the remote ones */
export async function careerStats(siteId: string) {
  const [row] = await db
    .select({
      openJobs: count(),
      hiringTeams: countDistinct(careerJobs.departmentId),
      remoteJobs: sql<number>`count(*) FILTER (WHERE ${careerJobs.workplace} = 'remote')::int`,
    })
    .from(careerJobs)
    .where(jobOpenOn(siteId));
  return {
    openJobs: Number(row?.openJobs ?? 0),
    hiringTeams: Number(row?.hiringTeams ?? 0),
    remoteJobs: Number(row?.remoteJobs ?? 0),
  };
}

/** GET /careers/jobs/:slug: the job page (status closed when its time is over), or null when not shown here */
export async function jobPage(siteId: string, slug: string) {
  const [job] = await db
    .select()
    .from(careerJobs)
    .where(and(eq(careerJobs.slug, slug), jobShownOn(siteId)));
  return job ? jobDetail(job) : null;
}

/** GET /careers/departments: every department, in the dashboard's order */
export async function departmentList() {
  const rows = await db
    .select()
    .from(careerDepartments)
    .orderBy(asc(careerDepartments.position), asc(careerDepartments.label));
  return { items: rows.map((d, i) => ({ id: d.slug, label: d.label, tone: d.tone, order: i + 1 })) };
}
