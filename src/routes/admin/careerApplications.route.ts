import { Hono } from 'hono';
import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, lte, or, type SQL } from 'drizzle-orm';
import { db } from '../../config/db';
import {
  careerApplicationAnswers,
  careerApplicationEmails,
  careerApplicationEvents,
  careerApplicationNotes,
  careerApplications,
  careerConsentVersions,
  careerJobs,
  careerFormSettings,
  sites,
  users,
} from '../../db/schema';
import { toCsv } from '../../lib/csv';
import { AppError, notFound } from '../../lib/errors';
import { keyOf, keysetPage, keysOf } from '../../lib/keyset';
import { likePattern } from '../../lib/pagination';
import { validate } from '../../lib/validate';
import { toXlsx } from '../../lib/xlsx';
import { requireRole } from '../../middlewares/rbac';
import { careerTemplates, fillTemplate, mailHtml } from '../../services/careerEmailTemplate.service';
import { deleteApplication } from '../../services/careerMaintenance.service';
import { deliver } from '../../services/careerMailer.service';
import { cvStorage } from '../../services/cvStorage.service';
import { idParam } from '../../validators/common.validator';
import {
  applicationEmailSchema,
  applicationListQuery,
  applicationNoteSchema,
  emailDraftQuery,
  updateApplicationSchema,
  type ApplicationFilter,
} from '../../validators/careerApplication.validator';
import type { AppEnv } from '../../types';

/*
 * The applications inbox: HR and super admins. Every change of status, rating or reviewer, every note,
 * email and CV download is a line in the application's history. The applicant's IP, the CV's place on
 * the disk and its hash stay on the server.
 */
const r = new Hono<AppEnv>();
r.use('*', requireRole('HR'));

const a = careerApplications;

function filters(q: ApplicationFilter) {
  const conds: (SQL | undefined)[] = [];
  if (q.siteId) conds.push(eq(a.siteId, q.siteId));
  if (q.jobId) conds.push(eq(a.jobId, q.jobId));
  if (q.kind) conds.push(eq(a.kind, q.kind));
  if (q.status) conds.push(eq(a.status, q.status));
  if (q.assignedTo)
    conds.push(q.assignedTo === 'none' ? isNull(a.assignedTo) : eq(a.assignedTo, q.assignedTo));
  if (q.from) conds.push(gte(a.createdAt, q.from));
  if (q.to) conds.push(lte(a.createdAt, q.to));
  if (q.q) {
    const like = likePattern(q.q);
    conds.push(or(ilike(a.fullName, like), ilike(a.email, like), ilike(a.reference, like)));
  }
  return and(...conds);
}

const listCols = {
  id: a.id,
  reference: a.reference,
  siteId: a.siteId,
  siteName: sites.name,
  kind: a.kind,
  jobId: a.jobId,
  // as it was when they applied
  jobTitle: a.jobTitleAtApply,
  fullName: a.fullName,
  email: a.email,
  status: a.status,
  rating: a.rating,
  assignedTo: a.assignedTo,
  assignedName: users.name,
  createdAt: a.createdAt,
};

const newestFirst = { sig: 'career-applications', keys: [keyOf(a.createdAt, 'desc'), keyOf(a.id, 'desc')] };

// GET /admin/careers/applications?status=&jobId=&kind=open&siteId=&assignedTo=none&from=&to=&q=&cursor=
r.get('/', validate('query', applicationListQuery), async (c) => {
  const q = c.req.valid('query');
  const where = filters(q);
  const [page, totalRes] = await Promise.all([
    keysetPage(newestFirst, q, (p) =>
      db
        .select({ ...listCols, __key: keysOf(newestFirst) })
        .from(a)
        .innerJoin(sites, eq(sites.id, a.siteId))
        .leftJoin(users, eq(users.id, a.assignedTo))
        .where(and(where, p.where))
        .orderBy(...p.orderBy)
        .limit(p.limit),
    ),
    db.select({ total: count() }).from(a).where(where),
  ]);
  return c.json({
    success: true,
    data: page.data,
    meta: { limit: q.limit, total: totalRes[0]?.total ?? 0, ...page.cursors },
  });
});

// GET /admin/careers/applications/jobs — the job filter: only jobs someone applied to.
// This and the exports must stay above /:id, or they are read as an id (400).
r.get('/jobs', async (c) => {
  const rows = await db
    .select({ jobId: a.jobId, title: careerJobs.title, count: count() })
    .from(a)
    .leftJoin(careerJobs, eq(careerJobs.id, a.jobId))
    .groupBy(a.jobId, careerJobs.title)
    .orderBy(asc(careerJobs.title));
  return c.json({ success: true, data: rows });
});

/** One entry per question (a checkbox answer is a row per ticked option), by application */
function groupAnswers(rows: (typeof careerApplicationAnswers.$inferSelect)[]) {
  const out = new Map<string, { key: string; label: string; type: string; values: string[] }[]>();
  for (const x of rows) {
    const list = out.get(x.applicationId) ?? [];
    out.set(x.applicationId, list);
    const same = list.find((l) => l.key === x.questionKey);
    if (same) same.values.push(x.value);
    else list.push({ key: x.questionKey, label: x.questionLabel, type: x.questionType, values: [x.value] });
  }
  return out;
}

const EXPORT_HEADER = [
  'reference',
  'site',
  'job',
  'status',
  'rating',
  'reviewer',
  'fullName',
  'email',
  'phone',
  'location',
  'linkedinUrl',
  'portfolioUrl',
  'coverLetter',
  'answers',
  'cv',
  'appliedAt',
];
/** An Excel cell holds 32 767 characters */
const cell = (s: string | null) => (s && s.length > 32_000 ? `${s.slice(0, 32_000)}…` : s);

/** Same filters as the list, newest first, at most 10 000 */
async function exportRows(q: ApplicationFilter) {
  const rows = await db
    .select({ app: a, siteName: sites.name, reviewer: users.name })
    .from(a)
    .innerJoin(sites, eq(sites.id, a.siteId))
    .leftJoin(users, eq(users.id, a.assignedTo))
    .where(filters(q))
    .orderBy(desc(a.createdAt), desc(a.id))
    .limit(10_000);
  const answers: ReturnType<typeof groupAnswers> = new Map();
  for (let i = 0; i < rows.length; i += 1000) {
    const ids = rows.slice(i, i + 1000).map((x) => x.app.id);
    const some = await db
      .select()
      .from(careerApplicationAnswers)
      .where(inArray(careerApplicationAnswers.applicationId, ids))
      .orderBy(asc(careerApplicationAnswers.position));
    for (const [id, list] of groupAnswers(some)) answers.set(id, list);
  }
  return rows.map(({ app, siteName, reviewer }) => [
    app.reference,
    siteName,
    app.jobTitleAtApply ?? 'Open application',
    app.status,
    app.rating,
    reviewer,
    app.fullName,
    app.email,
    app.phone,
    app.location,
    app.linkedinUrl,
    app.portfolioUrl,
    cell(app.coverLetter),
    cell((answers.get(app.id) ?? []).map((x) => `${x.label}: ${x.values.join(', ')}`).join('\n')),
    app.cvOriginalName,
    app.createdAt,
  ]);
}

const exportName = (ext: string) =>
  `attachment; filename="applications-${new Date().toISOString().slice(0, 10)}.${ext}"`;

r.get('/export.csv', validate('query', applicationListQuery), async (c) => {
  const csv = toCsv(EXPORT_HEADER, await exportRows(c.req.valid('query')));
  return c.body(csv, 200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': exportName('csv'),
    'Cache-Control': 'no-store',
  });
});

r.get('/export.xlsx', validate('query', applicationListQuery), async (c) => {
  const file = await toXlsx('Applications', EXPORT_HEADER, await exportRows(c.req.valid('query')));
  return c.body(file, 200, {
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': exportName('xlsx'),
    'Cache-Control': 'no-store',
  });
});

/** The application with the names around it, or 404 */
async function load(id: string) {
  const [row] = await db
    .select({
      app: a,
      siteName: sites.name,
      assignedName: users.name,
      consentVersion: careerConsentVersions.version,
      hiringEmail: careerFormSettings.hiringEmail,
    })
    .from(a)
    .innerJoin(sites, eq(sites.id, a.siteId))
    .leftJoin(users, eq(users.id, a.assignedTo))
    .leftJoin(careerConsentVersions, eq(careerConsentVersions.id, a.consentVersionId))
    .leftJoin(careerFormSettings, eq(careerFormSettings.siteId, a.siteId))
    .where(eq(a.id, id));
  if (!row) throw notFound('Application');
  return row;
}

async function detail(id: string) {
  const { app, siteName, assignedName, consentVersion } = await load(id);
  const [answers, events, notes, emails] = await Promise.all([
    db
      .select()
      .from(careerApplicationAnswers)
      .where(eq(careerApplicationAnswers.applicationId, id))
      .orderBy(asc(careerApplicationAnswers.position)),
    db
      .select({
        id: careerApplicationEvents.id,
        at: careerApplicationEvents.at,
        actor: users.name,
        kind: careerApplicationEvents.kind,
        fromStatus: careerApplicationEvents.fromStatus,
        toStatus: careerApplicationEvents.toStatus,
        detail: careerApplicationEvents.detail,
      })
      .from(careerApplicationEvents)
      .leftJoin(users, eq(users.id, careerApplicationEvents.actorId))
      .where(eq(careerApplicationEvents.applicationId, id))
      .orderBy(desc(careerApplicationEvents.at), desc(careerApplicationEvents.id)),
    db
      .select({
        id: careerApplicationNotes.id,
        author: users.name,
        body: careerApplicationNotes.body,
        createdAt: careerApplicationNotes.createdAt,
      })
      .from(careerApplicationNotes)
      .leftJoin(users, eq(users.id, careerApplicationNotes.authorId))
      .where(eq(careerApplicationNotes.applicationId, id))
      .orderBy(desc(careerApplicationNotes.createdAt), desc(careerApplicationNotes.id)),
    db
      .select({
        id: careerApplicationEmails.id,
        template: careerApplicationEmails.template,
        to: careerApplicationEmails.to,
        subject: careerApplicationEmails.subject,
        body: careerApplicationEmails.body,
        sentBy: users.name,
        sentAt: careerApplicationEmails.sentAt,
        error: careerApplicationEmails.error,
      })
      .from(careerApplicationEmails)
      .leftJoin(users, eq(users.id, careerApplicationEmails.sentBy))
      .where(eq(careerApplicationEmails.applicationId, id))
      .orderBy(desc(careerApplicationEmails.sentAt), desc(careerApplicationEmails.id)),
  ]);
  return {
    id: app.id,
    reference: app.reference,
    siteId: app.siteId,
    siteName,
    kind: app.kind,
    jobId: app.jobId,
    jobTitle: app.jobTitleAtApply,
    fullName: app.fullName,
    email: app.email,
    phone: app.phone,
    location: app.location,
    linkedinUrl: app.linkedinUrl,
    portfolioUrl: app.portfolioUrl,
    coverLetter: app.coverLetter,
    consentVersion,
    consentAt: app.consentAt,
    cv: { name: app.cvOriginalName, mime: app.cvMime, size: app.cvSize },
    status: app.status,
    rating: app.rating,
    assignedTo: app.assignedTo,
    assignedName,
    candidateNotifiedAt: app.candidateNotifiedAt,
    teamNotifiedAt: app.teamNotifiedAt,
    createdAt: app.createdAt,
    answers: groupAnswers(answers).get(id) ?? [],
    events,
    notes,
    emails,
  };
}

r.get('/:id', validate('param', idParam), async (c) =>
  c.json({ success: true, data: await detail(c.req.valid('param').id) }),
);

// PATCH /admin/careers/applications/:id { status?, rating?, assignedTo? }
r.patch('/:id', validate('param', idParam), validate('json', updateApplicationSchema), async (c) => {
  const { id } = c.req.valid('param');
  const body = c.req.valid('json');
  const actorId = c.get('user').id;
  await db.transaction(async (tx) => {
    // locked: two people changing it at once each get a true "from → to" in the history
    const [before] = await tx.select().from(a).where(eq(a.id, id)).for('update');
    if (!before) throw notFound('Application');
    const line = { applicationId: id, actorId };
    const set: Partial<typeof a.$inferInsert> = {};
    const events: (typeof careerApplicationEvents.$inferInsert)[] = [];
    if (body.status !== undefined && body.status !== before.status) {
      set.status = body.status;
      events.push({ ...line, kind: 'status', fromStatus: before.status, toStatus: body.status });
    }
    if (body.rating !== undefined && body.rating !== before.rating) {
      set.rating = body.rating;
      const detail = body.rating === null ? 'Rating removed' : `${body.rating} of 5`;
      events.push({ ...line, kind: 'rating', detail });
    }
    if (body.assignedTo !== undefined && body.assignedTo !== before.assignedTo) {
      let name = 'Nobody';
      if (body.assignedTo) {
        const mayReview = and(eq(users.isActive, true), inArray(users.role, ['HR', 'SUPER_ADMIN']));
        const [u] = await tx
          .select({ name: users.name })
          .from(users)
          .where(and(eq(users.id, body.assignedTo), mayReview));
        const message = 'Pick a reviewer from the list';
        if (!u) throw new AppError(400, 'VALIDATION_ERROR', message, [{ path: 'assignedTo', message }]);
        name = u.name;
      }
      set.assignedTo = body.assignedTo;
      events.push({ ...line, kind: 'assigned', detail: name });
    }
    if (!events.length) return;
    await tx.update(a).set(set).where(eq(a.id, id));
    await tx.insert(careerApplicationEvents).values(events);
  });
  return c.json({ success: true, data: await detail(id) });
});

r.post('/:id/notes', validate('param', idParam), validate('json', applicationNoteSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { body } = c.req.valid('json');
  const actorId = c.get('user').id;
  await load(id);
  await db.transaction(async (tx) => {
    await tx.insert(careerApplicationNotes).values({ applicationId: id, authorId: actorId, body });
    await tx.insert(careerApplicationEvents).values({ applicationId: id, actorId, kind: 'note' });
  });
  return c.json({ success: true, data: await detail(id) }, 201);
});

// GET /admin/careers/applications/:id/cv — the file, always as a download (never opened in our origin)
r.get('/:id/cv', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const { app } = await load(id);
  const storage = cvStorage();
  if (!storage)
    throw new AppError(503, 'SERVICE_UNAVAILABLE', 'CV storage is not set up on the server (CV_STORAGE_DIR)');
  const file = await storage.get(app.cvStorageKey);
  if (!file) {
    console.error('[careers] CV file missing', app.reference, app.cvStorageKey);
    throw new AppError(404, 'CV_MISSING', 'The CV file is not on the server any more');
  }
  await db
    .insert(careerApplicationEvents)
    .values({ applicationId: id, actorId: c.get('user').id, kind: 'cv_downloaded' });
  // the plain name for old clients, the real one (Bangla, accents …) beside it (RFC 5987)
  const name = `${app.reference} ${app.cvOriginalName}`;
  const ascii = name.replace(/[^\x20-\x7e]|["\\]/g, '_');
  const utf8 = encodeURIComponent(name).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16)}`);
  return c.body(new Uint8Array(file), 200, {
    'Content-Type': app.cvMime,
    'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`,
    'Content-Length': String(file.length),
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  });
});

// GET /admin/careers/applications/:id/email-draft?status=interview
r.get('/:id/email-draft', validate('param', idParam), validate('query', emailDraftQuery), async (c) => {
  const { app, siteName, hiringEmail } = await load(c.req.valid('param').id);
  const status = c.req.valid('query').status ?? app.status;
  const t = (await careerTemplates()).find((x) => x.status === status)!;
  return c.json({
    success: true,
    data: { template: status, to: app.email, replyTo: hiringEmail, ...fillTemplate(t, { ...app, siteName }) },
  });
});

// POST /admin/careers/applications/:id/email { subject, body, template? }
r.post('/:id/email', validate('param', idParam), validate('json', applicationEmailSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { body, template, ...rest } = c.req.valid('json');
  const subject = rest.subject.replace(/\s+/g, ' ');
  const actorId = c.get('user').id;
  const { app, hiringEmail } = await load(id);
  const sent = await deliver([app.email], subject, mailHtml(body), hiringEmail).catch((e) => {
    console.error('[careers] email failed', id, e);
    return { ok: false as const, error: 'The email service did not answer' };
  });
  await db.transaction(async (tx) => {
    await tx.insert(careerApplicationEmails).values({
      applicationId: id,
      template,
      to: app.email,
      subject,
      body,
      sentBy: actorId,
      resendId: sent.ok ? sent.id : null,
      error: sent.ok ? null : sent.error.slice(0, 500),
    });
    if (sent.ok)
      await tx
        .insert(careerApplicationEvents)
        .values({ applicationId: id, actorId, kind: 'email_sent', detail: subject });
  });
  if (!sent.ok) throw new AppError(502, 'EMAIL_FAILED', `The email was not sent: ${sent.error}`);
  return c.json({ success: true, data: await detail(id) }, 201);
});

// DELETE /admin/careers/applications/:id — with the CV, for good
r.delete('/:id', validate('param', idParam), async (c) => {
  const { app } = await load(c.req.valid('param').id);
  try {
    await deleteApplication(app);
  } catch (e) {
    console.error('[careers] delete failed', app.id, e);
    throw new AppError(
      503,
      'DELETE_FAILED',
      'The application could not be deleted. It is still here: try again.',
    );
  }
  return c.json({ success: true, data: { deleted: true } });
});

export default r;
