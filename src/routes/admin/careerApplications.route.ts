import { Hono } from 'hono';
import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, lte, or, type SQL } from 'drizzle-orm';
import { db } from '../../config/db';
import {
  careerApplicationEmailFiles,
  careerApplicationEmails,
  careerApplicationEvents,
  careerApplicationNotes,
  careerApplications,
  careerJobs,
  sites,
  users,
} from '../../db/schema';
import { toCsv } from '../../lib/csv';
import { AppError, badRequest, notFound } from '../../lib/errors';
import { keyOf, keysetPage, keysOf } from '../../lib/keyset';
import { likePattern } from '../../lib/pagination';
import { parseOr400, validate } from '../../lib/validate';
import { toXlsx } from '../../lib/xlsx';
import { requireRole } from '../../middlewares/rbac';
import { careerTemplate, fillTemplate, mailHtml } from '../../services/careerEmailTemplate.service';
import { deleteApplication } from '../../services/careerMaintenance.service';
import { dropMailFiles, keepMailFiles } from '../../services/careerMailFiles.service';
import { careersReplyTo, deliver } from '../../services/careerMailer.service';
import { cvStorage } from '../../services/cvStorage.service';
import { idParam } from '../../validators/common.validator';
import {
  applicationEmailSchema,
  applicationListQuery,
  applicationNoteSchema,
  emailDraftQuery,
  emailFileParam,
  emailPreviewSchema,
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
    })
    .from(a)
    .innerJoin(sites, eq(sites.id, a.siteId))
    .leftJoin(users, eq(users.id, a.assignedTo))
    .where(eq(a.id, id));
  if (!row) throw notFound('Application');
  return row;
}

async function detail(id: string) {
  const { app, siteName, assignedName } = await load(id);
  const [events, notes, emails, files] = await Promise.all([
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
    db
      .select({
        id: careerApplicationEmailFiles.id,
        emailId: careerApplicationEmailFiles.emailId,
        name: careerApplicationEmailFiles.name,
        mime: careerApplicationEmailFiles.mime,
        size: careerApplicationEmailFiles.size,
      })
      .from(careerApplicationEmailFiles)
      .innerJoin(careerApplicationEmails, eq(careerApplicationEmails.id, careerApplicationEmailFiles.emailId))
      .where(eq(careerApplicationEmails.applicationId, id))
      .orderBy(asc(careerApplicationEmailFiles.position)),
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
    consentAt: app.consentAt,
    cv: { name: app.cvOriginalName, mime: app.cvMime, size: app.cvSize },
    status: app.status,
    rating: app.rating,
    assignedTo: app.assignedTo,
    assignedName,
    candidateNotifiedAt: app.candidateNotifiedAt,
    teamNotifiedAt: app.teamNotifiedAt,
    createdAt: app.createdAt,
    events,
    notes,
    emails: emails.map((m) => ({
      ...m,
      files: files.filter((f) => f.emailId === m.id).map(({ emailId: _, ...f }) => f),
    })),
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

const fileStorage = () => {
  const storage = cvStorage();
  if (!storage)
    throw new AppError(
      503,
      'SERVICE_UNAVAILABLE',
      'File storage is not set up on the server (CV_STORAGE_DIR)',
    );
  return storage;
};
/** Always a download, never opened in our origin */
function download(file: Buffer, mime: string, name: string) {
  // the plain name for old clients, the real one (Bangla, accents …) beside it (RFC 5987)
  const ascii = name.replace(/[^\x20-\x7e]|["\\]/g, '_');
  const utf8 = encodeURIComponent(name).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16)}`);
  return {
    bytes: new Uint8Array(file),
    headers: {
      'Content-Type': mime,
      'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`,
      'Content-Length': String(file.length),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    },
  };
}

// GET /admin/careers/applications/:id/cv
r.get('/:id/cv', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const { app } = await load(id);
  const file = await fileStorage().get(app.cvStorageKey);
  if (!file) {
    console.error('[careers] CV file missing', app.reference, app.cvStorageKey);
    throw new AppError(404, 'CV_MISSING', 'The CV file is not on the server any more');
  }
  await db
    .insert(careerApplicationEvents)
    .values({ applicationId: id, actorId: c.get('user').id, kind: 'cv_downloaded' });
  const d = download(file, app.cvMime, `${app.reference} ${app.cvOriginalName}`);
  return c.body(d.bytes, 200, d.headers);
});

// GET /admin/careers/applications/:id/email-files/:fileId — a file that went with one of its emails
r.get('/:id/email-files/:fileId', validate('param', emailFileParam), async (c) => {
  const { id, fileId } = c.req.valid('param');
  const f = careerApplicationEmailFiles;
  const [row] = await db
    .select({ key: f.storageKey, name: f.name, mime: f.mime })
    .from(f)
    .innerJoin(careerApplicationEmails, eq(careerApplicationEmails.id, f.emailId))
    .where(and(eq(f.id, fileId), eq(careerApplicationEmails.applicationId, id)));
  if (!row) throw notFound('File');
  const file = await fileStorage().get(row.key);
  if (!file) {
    console.error('[careers] email file missing', row.key);
    throw new AppError(404, 'FILE_MISSING', 'The file is not on the server any more');
  }
  const d = download(file, row.mime, row.name);
  return c.body(d.bytes, 200, d.headers);
});

// GET /admin/careers/applications/:id/email-draft?template=interview (or a template's id)
r.get('/:id/email-draft', validate('param', idParam), validate('query', emailDraftQuery), async (c) => {
  const { app, siteName } = await load(c.req.valid('param').id);
  const t = await careerTemplate(c.req.valid('query').template ?? app.status);
  if (!t) throw notFound('Template');
  return c.json({
    success: true,
    data: {
      template: t.key,
      to: app.email,
      replyTo: careersReplyTo(),
      ...fillTemplate(t, { ...app, siteName }),
    },
  });
});

const oneLine = (s: string) => s.replace(/\s+/g, ' ');

// POST /admin/careers/applications/:id/email-preview { subject, body } → the email exactly as it would
// go out. Nothing is sent or kept
r.post('/:id/email-preview', validate('param', idParam), validate('json', emailPreviewSchema), async (c) => {
  const { app, siteName } = await load(c.req.valid('param').id);
  const { subject, body } = c.req.valid('json');
  return c.json({
    success: true,
    data: {
      to: app.email,
      replyTo: careersReplyTo(),
      subject: oneLine(subject),
      html: mailHtml(body, { siteName, reference: app.reference }),
    },
  });
});

// POST /admin/careers/applications/:id/email — multipart: subject, body, template?, files (PDF, PNG, JPG)
r.post('/:id/email', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  if (!(c.req.header('content-type') ?? '').toLowerCase().startsWith('multipart/form-data'))
    throw badRequest('Send the email as multipart/form-data');
  const form = await c.req.formData().catch(() => {
    throw badRequest('The form could not be read');
  });
  const { body, template, ...rest } = parseOr400(applicationEmailSchema, {
    subject: form.get('subject'),
    body: form.get('body'),
    template: form.get('template') ?? undefined,
  });
  const subject = oneLine(rest.subject);
  const actorId = c.get('user').id;
  const { app, siteName } = await load(id);
  const templateName = template ? (await careerTemplate(template))?.name : undefined;
  const files = await keepMailFiles(
    form.getAll('files').filter((f): f is File => f instanceof File && f.size > 0),
  );
  const html = mailHtml(body, { siteName, reference: app.reference });
  const sent = await deliver([app.email], subject, html, careersReplyTo(), files).catch((e) => {
    console.error('[careers] email failed', id, e);
    return { ok: false as const, error: 'The email service did not answer' };
  });
  if (!sent.ok) await dropMailFiles(files);
  await db.transaction(async (tx) => {
    const [mail] = await tx
      .insert(careerApplicationEmails)
      .values({
        applicationId: id,
        template: templateName,
        to: app.email,
        subject,
        body,
        sentBy: actorId,
        resendId: sent.ok ? sent.id : null,
        error: sent.ok ? null : sent.error.slice(0, 500),
      })
      .returning({ id: careerApplicationEmails.id });
    if (sent.ok && files.length)
      await tx
        .insert(careerApplicationEmailFiles)
        .values(files.map(({ bytes: _, ...f }, position) => ({ ...f, emailId: mail!.id, position })));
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
