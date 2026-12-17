import { and, asc, count, desc, eq, exists, ilike, ne, or, sql, type SQL } from 'drizzle-orm';
import { db } from '../config/db';
import { careerDepartments, careerJobs, careerJobSkills } from '../db/schema';
import { encodeCursor } from '../lib/cursor';
import { likePattern } from '../lib/pagination';
import type { PublicJobsQuery } from '../validators/career.validator';
import { jobOpenOn } from './careerOpen';
import { cardLists, jobCard, jobDetail } from './careerJobPage.service';

/*
 * The website's job board, done on the server: only open jobs of this website, newest posted first,
 * filtered and searched here, a page at a time after ?cursor=.
 */

/** The posted day used for order and cursor: a published job always has one, the fallback is defensive */
const postedKey = sql<string>`coalesce(${careerJobs.postedAt}, ${careerJobs.createdAt}::date)`;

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
  const conds: SQL[] = [jobOpenOn(siteId)];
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
  const after = q.cursor
    ? sql`(${postedKey}, ${careerJobs.id}) < (${q.cursor.postedAt}::date, ${q.cursor.id}::uuid)`
    : undefined;

  const [rows, [total]] = await Promise.all([
    db
      .select({ job: careerJobs, postedKey: sql<string>`${postedKey}::text` })
      .from(careerJobs)
      .where(and(where, after))
      .orderBy(desc(postedKey), desc(careerJobs.id))
      .limit(q.limit + 1),
    db.select({ total: count() }).from(careerJobs).where(where),
  ]);
  const page = rows.slice(0, q.limit);
  const last = page.at(-1);
  const lists = await cardLists(page.map((r) => r.job.id));
  return {
    items: page.map((r) => jobCard(r.job, lists)),
    nextCursor: rows.length > q.limit && last ? encodeCursor([last.postedKey, last.job.id]) : null,
    total: Number(total?.total ?? 0),
  };
}

/** GET /careers/jobs/:slug: the job page, or null when it is not open on this website */
export async function openJobPage(siteId: string, slug: string) {
  const [job] = await db
    .select()
    .from(careerJobs)
    .where(and(eq(careerJobs.slug, slug), jobOpenOn(siteId)));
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
