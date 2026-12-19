import { Hono, type Context } from 'hono';
import { and, count, eq, ilike, inArray, ne, or, sql } from 'drizzle-orm';
import { db } from '../../config/db';
import {
  careerDepartments,
  careerJobRemoteCountries,
  careerJobs,
  careerJobSites,
  sites,
  type CareerJob,
} from '../../db/schema';
import { AppError, badRequest, notFound } from '../../lib/errors';
import { keyOf, keysetPage, keysOf } from '../../lib/keyset';
import { likePattern } from '../../lib/pagination';
import { salaryText } from '../../lib/salaryText';
import { validate } from '../../lib/validate';
import { requireRole } from '../../middlewares/rbac';
import { careerJobTarget, refreshCareers } from '../../services/careerRevalidation';
import { utcTodayString } from '../../services/careerOpen';
import {
  duplicateJob,
  jobListsForAdmin,
  replaceJobLines,
  replaceRemoteCountries,
} from '../../services/careerJobRows.service';
import { locationText, placeOf } from '../../services/careerPlaces.service';
import { idParam } from '../../validators/common.validator';
import {
  adminJobListQuery,
  createJobSchema,
  duplicateJobSchema,
  JOB_LIST_BODY,
  jobListParam,
  updateJobSchema,
  type UpdateJobInput,
} from '../../validators/career.validator';
import { siteIdsSchema } from '../../validators/service.validator';
import type { AppEnv } from '../../types';

/*
 * Job posts: HR and super admins. A job is a draft until it is published; closed takes no applications;
 * archived is out of the default list. The website shows a job only while it is open (careerOpen.ts).
 */
const r = new Hono<AppEnv>();
r.use('*', requireRole('HR'));

const fieldError = (status: 400 | 409, code: string, path: string, message: string) =>
  new AppError(status, code, message, [{ path, message }]);

async function current(id: string) {
  const [row] = await db.select().from(careerJobs).where(eq(careerJobs.id, id));
  if (!row) throw notFound('Job');
  return row;
}

async function assertSlugFree(slug: string, exceptId?: string) {
  const [hit] = await db
    .select({ id: careerJobs.id })
    .from(careerJobs)
    .where(and(eq(careerJobs.slug, slug), exceptId ? ne(careerJobs.id, exceptId) : undefined));
  if (hit) throw fieldError(409, 'SLUG_TAKEN', 'slug', 'Another job already uses this slug');
}

async function assertDepartment(id: string) {
  const [hit] = await db
    .select({ id: careerDepartments.id })
    .from(careerDepartments)
    .where(eq(careerDepartments.id, id));
  if (!hit) throw fieldError(400, 'VALIDATION_ERROR', 'departmentId', 'Pick a department from the list');
}

const SALARY_FIELDS = ['baseSalaryCurrency', 'baseSalaryUnit', 'baseSalaryMin', 'baseSalaryMax'] as const;

/**
 * The salary columns and line, made again when any of them is sent. A type with an amount needs all four
 * base fields; any other type has none, so they are emptied.
 */
function salaryChange(before: CareerJob, patch: UpdateJobInput) {
  if (patch.salaryType === undefined && SALARY_FIELDS.every((k) => patch[k] === undefined)) return {};
  const v = {
    salaryType: patch.salaryType ?? before.salaryType,
    baseSalaryCurrency: patch.baseSalaryCurrency ?? before.baseSalaryCurrency,
    baseSalaryUnit: patch.baseSalaryUnit ?? before.baseSalaryUnit,
    baseSalaryMin: patch.baseSalaryMin ?? before.baseSalaryMin,
    baseSalaryMax: patch.baseSalaryMax ?? before.baseSalaryMax,
  };
  if (v.salaryType !== 'amount' && v.salaryType !== 'amount_negotiable') {
    if (SALARY_FIELDS.some((k) => patch[k] != null))
      throw fieldError(400, 'VALIDATION_ERROR', 'salaryType', 'Pick a type with an amount for these numbers');
    const none = {
      ...v,
      baseSalaryCurrency: null,
      baseSalaryUnit: null,
      baseSalaryMin: null,
      baseSalaryMax: null,
    };
    return { ...none, salary: salaryText(none) };
  }
  // null = emptied in the form: missing, even when the job had one
  const empty = SALARY_FIELDS.filter((k) => patch[k] === null || v[k] == null);
  if (empty.length)
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'The salary is not complete',
      empty.map((path) => ({ path, message: 'Fill this in' })),
    );
  if (v.baseSalaryMin! > v.baseSalaryMax!)
    throw fieldError(400, 'VALIDATION_ERROR', 'baseSalaryMax', 'This must not be below the first amount');
  return { ...v, salary: salaryText(v) };
}

/**
 * Workplace, city and countries are one thing: an office job has a city and no countries, a remote job has
 * countries (or none: anywhere) and no city. The location line is made again from them.
 */
async function locationChange(before: CareerJob, patch: UpdateJobInput) {
  const sent = [patch.workplace, patch.place, patch.remoteCountries, patch.timeZone];
  if (sent.every((x) => x === undefined)) return null;
  const workplace = patch.workplace ?? before.workplace;
  const remote = workplace === 'remote';
  const place = remote ? null : patch.place === undefined ? placeOf(before) : patch.place;
  const countries = !remote
    ? []
    : (patch.remoteCountries ??
      (
        await db
          .select({ country: careerJobRemoteCountries.country })
          .from(careerJobRemoteCountries)
          .where(eq(careerJobRemoteCountries.jobId, before.id))
          .orderBy(careerJobRemoteCountries.position)
      ).map((r) => r.country));
  if (!remote && !place && before.status === 'published')
    throw fieldError(400, 'VALIDATION_ERROR', 'place', 'Pick the city: the job is live');
  return {
    countries,
    fields: {
      jobCity: place?.city ?? null,
      jobRegion: place?.region ?? null,
      jobCountry: place?.country ?? null,
      location: locationText(
        workplace,
        place,
        countries,
        patch.timeZone === undefined ? before.timeZone : patch.timeZone,
      ),
    },
  };
}

/** The job after this change must still fit together: dates in order */
function assertFits(before: CareerJob, patch: UpdateJobInput) {
  const v = { ...before, ...patch };
  if (v.postedAt && v.closesAt && v.closesAt < v.postedAt)
    throw fieldError(
      400,
      'VALIDATION_ERROR',
      'closesAt',
      'The closing date must not be before the posted date',
    );
}

const siteIdsOf = sql<string[]>`coalesce(
  (SELECT json_agg(js.site_id ORDER BY js.site_id) FROM ${careerJobSites} js WHERE js.job_id = ${careerJobs.id}),
  '[]'::json
)`;

// GET /admin/careers/jobs?q=&status=&departmentId=&siteId=&cursor=&limit= — last changed first
r.get('/', validate('query', adminJobListQuery), async (c) => {
  const { q, status, departmentId, siteId, cursor, limit } = c.req.valid('query');
  const where = and(
    q ? or(ilike(careerJobs.title, likePattern(q)), ilike(careerJobs.slug, likePattern(q))) : undefined,
    // archived jobs only when asked for
    status ? eq(careerJobs.status, status) : ne(careerJobs.status, 'archived'),
    departmentId ? eq(careerJobs.departmentId, departmentId) : undefined,
    siteId
      ? sql`EXISTS (SELECT 1 FROM ${careerJobSites} js WHERE js.job_id = ${careerJobs.id} AND js.site_id = ${siteId})`
      : undefined,
  );
  const spec = {
    sig: 'career-jobs',
    keys: [keyOf(careerJobs.updatedAt, 'desc'), keyOf(careerJobs.id, 'desc')],
  };
  const [page, [total]] = await Promise.all([
    keysetPage(spec, { cursor, limit }, (p) =>
      db
        .select({
          __key: keysOf(spec),
          id: careerJobs.id,
          slug: careerJobs.slug,
          title: careerJobs.title,
          departmentId: careerJobs.departmentId,
          department: careerDepartments.label,
          status: careerJobs.status,
          urgent: careerJobs.urgent,
          postedAt: careerJobs.postedAt,
          closesAt: careerJobs.closesAt,
          closedReason: careerJobs.closedReason,
          updatedAt: careerJobs.updatedAt,
          siteIds: siteIdsOf,
        })
        .from(careerJobs)
        .innerJoin(careerDepartments, eq(careerDepartments.id, careerJobs.departmentId))
        .where(and(where, p.where))
        .orderBy(...p.orderBy)
        .limit(p.limit),
    ),
    db.select({ total: count() }).from(careerJobs).where(where),
  ]);
  return c.json({
    success: true,
    data: page.data,
    meta: { limit, total: Number(total?.total ?? 0), ...page.cursors },
  });
});

/** A job as the editor reads it */
const forEditor = async (job: CareerJob) => ({
  ...job,
  place: placeOf(job),
  ...(await jobListsForAdmin(job.id)),
});

// POST /admin/careers/jobs { title, slug, departmentId } — a draft, on no website yet
r.post('/', validate('json', createJobSchema), async (c) => {
  const body = c.req.valid('json');
  await assertSlugFree(body.slug);
  await assertDepartment(body.departmentId);
  const user = c.get('user');
  const [row] = await db
    .insert(careerJobs)
    // a new job is remote, open to everywhere, until the editor says otherwise
    .values({
      ...body,
      location: locationText('remote', null, [], null),
      createdBy: user.id,
      updatedBy: user.id,
    })
    .returning();
  return c.json({ success: true, data: await forEditor(row!) }, 201);
});

// GET /admin/careers/jobs/:id — the job, its lists and websites
r.get('/:id', validate('param', idParam), async (c) => {
  const job = await current(c.req.valid('param').id);
  return c.json({ success: true, data: await forEditor(job) });
});

// PATCH /admin/careers/jobs/:id — only the fields sent change. The location and salary lines follow from them.
r.patch('/:id', validate('param', idParam), validate('json', updateJobSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { place, remoteCountries, ...body } = c.req.valid('json');
  const before = await current(id);
  if (body.slug && body.slug !== before.slug) await assertSlugFree(body.slug, id);
  if (body.departmentId) await assertDepartment(body.departmentId);
  assertFits(before, body);
  const salary = salaryChange(before, body);
  const where = await locationChange(before, { ...body, place, remoteCountries });
  const target = await careerJobTarget([id]);
  const row = await db.transaction(async (tx) => {
    if (where) await replaceRemoteCountries(tx, id, where.countries);
    const [saved] = await tx
      .update(careerJobs)
      .set({
        ...body,
        ...salary,
        ...where?.fields,
        updatedBy: c.get('user').id,
        updatedAt: new Date(),
      })
      .where(eq(careerJobs.id, id))
      .returning();
    return saved;
  });
  await refreshCareers('career-job.update', target, await careerJobTarget([id]));
  return c.json({ success: true, data: row });
});

// PUT /admin/careers/jobs/:id/lists/:list { items } — one list, whole, in this order
r.put('/:id/lists/:list', validate('param', jobListParam), async (c) => {
  const { id, list } = c.req.valid('param');
  const parsed = JOB_LIST_BODY[list].safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Invalid request data',
      parsed.error.issues.map((i) => ({ path: i.path.map(String).join('.'), message: i.message })),
    );
  await current(id);
  await db.transaction(async (tx) => {
    await replaceJobLines(tx, id, list, parsed.data.items);
    await tx
      .update(careerJobs)
      .set({ updatedBy: c.get('user').id, updatedAt: new Date() })
      .where(eq(careerJobs.id, id));
  });
  await refreshCareers('career-job.list', await careerJobTarget([id]));
  return c.json({ success: true, data: { items: parsed.data.items } });
});

// PUT /admin/careers/jobs/:id/sites { siteIds } — the websites that show it (while it is open)
r.put('/:id/sites', validate('param', idParam), validate('json', siteIdsSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { siteIds } = c.req.valid('json');
  await current(id);
  if (siteIds.length) {
    const known = await db.select({ id: sites.id }).from(sites).where(inArray(sites.id, siteIds));
    const missing = siteIds.filter((s) => !known.some((k) => k.id === s));
    if (missing.length) throw badRequest('Some sites do not exist — nothing was saved', { missing });
  }
  const target = await careerJobTarget([id]);
  await db.transaction(async (tx) => {
    await tx.delete(careerJobSites).where(eq(careerJobSites.jobId, id));
    if (siteIds.length)
      await tx.insert(careerJobSites).values(siteIds.map((siteId) => ({ jobId: id, siteId })));
    await tx
      .update(careerJobs)
      .set({ updatedBy: c.get('user').id, updatedAt: new Date() })
      .where(eq(careerJobs.id, id));
  });
  await refreshCareers('career-job.sites', target, await careerJobTarget([id]));
  return c.json({ success: true, data: { siteIds: [...siteIds].sort() } });
});

/** A free slug for a copy: <slug>-copy, then <slug>-copy-2, … */
async function copySlug(base: string) {
  const root = `${base.slice(0, 150)}-copy`;
  const taken = new Set(
    (
      await db
        .select({ slug: careerJobs.slug })
        .from(careerJobs)
        .where(sql`${careerJobs.slug} = ${root} OR ${careerJobs.slug} LIKE ${`${root}-%`}`)
    ).map((r) => r.slug),
  );
  if (!taken.has(root)) return root;
  for (let i = 2; ; i++) if (!taken.has(`${root}-${i}`)) return `${root}-${i}`;
}

// POST /admin/careers/jobs/:id/duplicate { slug?, title? } — a new draft with every field and list
r.post('/:id/duplicate', validate('param', idParam), validate('json', duplicateJobSchema), async (c) => {
  const { id } = c.req.valid('param');
  const body = c.req.valid('json');
  const src = await current(id);
  const slug = body.slug ?? (await copySlug(src.slug));
  if (body.slug) await assertSlugFree(slug);
  const copy = await duplicateJob(
    id,
    slug,
    body.title ?? `${src.title} (copy)`.slice(0, 200),
    c.get('user').id,
  );
  return c.json({ success: true, data: await forEditor(copy!) }, 201);
});

// POST /admin/careers/jobs/:id/publish — live (from draft, closed or archived). The posted date is the day it goes live.
r.post('/:id/publish', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const job = await current(id);
  // a draft from before the server made this line has none yet
  const location = job.location || (await locationChange(job, { workplace: job.workplace }))!.fields.location;
  const ready = { ...job, location };
  const missing = (['summary', 'location', 'level', 'experience'] as const)
    .filter((k) => !ready[k].trim())
    // the location line is made from the city: that is the box to fill in
    .map((k) => (k === 'location' ? 'place' : k));
  if (missing.length)
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Fill these in before publishing',
      missing.map((path) => ({ path, message: 'Fill this in before publishing' })),
    );
  const today = utcTodayString();
  if (job.closesAt && job.closesAt < today)
    throw fieldError(
      400,
      'VALIDATION_ERROR',
      'closesAt',
      'The closing date has passed: move it to today or later first',
    );
  const target = await careerJobTarget([id]);
  const [row] = await db
    .update(careerJobs)
    .set({
      status: 'published',
      location,
      postedAt: job.status === 'published' ? (job.postedAt ?? today) : today,
      publishedAt: job.publishedAt ?? new Date(),
      closedAt: null,
      closedReason: null,
      updatedBy: c.get('user').id,
      updatedAt: new Date(),
    })
    .where(eq(careerJobs.id, id))
    .returning();
  await refreshCareers('career-job.publish', target, await careerJobTarget([id]));
  return c.json({ success: true, data: row });
});

/** Change the status: close (no more applications), archive, or back to draft */
async function changeStatus(c: Context<AppEnv>, id: string, to: 'closed' | 'archived' | 'draft') {
  const job = await current(id);
  if (to === 'closed' && job.status !== 'published')
    throw new AppError(409, 'NOT_PUBLISHED', 'Only a published job can be closed');
  const target = await careerJobTarget([id]);
  const [row] = await db
    .update(careerJobs)
    .set({
      status: to,
      ...(to === 'closed' ? { closedAt: new Date(), closedReason: 'manual' as const } : {}),
      updatedBy: c.get('user').id,
      updatedAt: new Date(),
    })
    .where(eq(careerJobs.id, id))
    .returning();
  await refreshCareers(`career-job.${to}`, target, await careerJobTarget([id]));
  return c.json({ success: true, data: row });
}

r.post('/:id/close', validate('param', idParam), (c) => changeStatus(c, c.req.valid('param').id, 'closed'));
r.post('/:id/archive', validate('param', idParam), (c) =>
  changeStatus(c, c.req.valid('param').id, 'archived'),
);
r.post('/:id/unpublish', validate('param', idParam), (c) =>
  changeStatus(c, c.req.valid('param').id, 'draft'),
);

// DELETE /admin/careers/jobs/:id — only a draft that was never published; any other job is archived
r.delete('/:id', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const job = await current(id);
  if (job.status !== 'draft' || job.publishedAt)
    throw new AppError(
      409,
      'JOB_NOT_DRAFT',
      'Only a draft that was never published can be deleted. Close it instead.',
    );
  await db.delete(careerJobs).where(eq(careerJobs.id, id));
  return c.json({ success: true, data: { deleted: true } });
});

export default r;
