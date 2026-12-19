import { randomInt, randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { applicantIp } from '../../lib/clientIp';
import { AppError, badRequest } from '../../lib/errors';
import { rateLimit } from '../../middlewares/rateLimiter';
import { submitApplication, type IncomingCv } from '../../services/careerApplication.service';
import { CareerMailer } from '../../services/careerMailer.service';
import { applicationFieldsSchema, APPLICATION_KEYS } from '../../validators/careerApplication.validator';
import { validate } from '../../lib/validate';
import { jobSlugParam, publicJobsQuery } from '../../validators/career.validator';
import { careerCached } from '../../services/careerCache';
import { departmentList, jobBoardPage, openJobPage } from '../../services/careerJobList.service';
import { publicForm, publicPage } from '../../services/careerPage.service';
import type { AppEnv } from '../../types';

// The website's /careers and /careers/<slug> (the careers spec, part 2). Only open jobs of this website.
const r = new Hono<AppEnv>();

// GET /careers/departments — the job board's tabs
r.get('/departments', async (c) => {
  const site = c.get('site');
  return c.json({ success: true, data: await careerCached(site.id, ['departments'], departmentList) });
});

// GET /careers/jobs?department=&workplace=&employment=&q=&exclude=&limit=&cursor= — newest posted first
r.get('/jobs', validate('query', publicJobsQuery), async (c) => {
  const site = c.get('site');
  const q = c.req.valid('query');
  const parts = [
    'jobs',
    `d=${q.department ?? ''}`,
    `w=${q.workplace ?? ''}`,
    `e=${q.employment ?? ''}`,
    `q=${(q.q ?? '').toLowerCase()}`,
    `x=${q.exclude ?? ''}`,
    String(q.limit),
    c.req.query('cursor') ?? 'first',
  ];
  const data = await careerCached(site.id, parts, () => jobBoardPage(site.id, q), true);
  return c.json({ success: true, data });
});

// GET /careers/jobs/:slug — 404 JOB_NOT_FOUND when it is a draft, closed, past its closing day or not here
r.get('/jobs/:slug', validate('param', jobSlugParam), async (c) => {
  const site = c.get('site');
  const { slug } = c.req.valid('param');
  const data = await careerCached(site.id, ['job', slug], () => openJobPage(site.id, slug), true);
  if (!data) throw new AppError(404, 'JOB_NOT_FOUND', 'This job is not open');
  return c.json({ success: true, data });
});

// GET /careers/page — the texts and lists of /careers, and stats (counted from the open jobs, so daily)
r.get('/page', async (c) => {
  const site = c.get('site');
  const data = await careerCached(site.id, ['page'], () => publicPage(site.id), true);
  if (!data) throw new AppError(404, 'NOT_FOUND', 'This website has no careers page');
  return c.json({ success: true, data });
});

// GET /careers/application-form — the fields, questions, CV rules, consent and thank-you texts
r.get('/application-form', async (c) => {
  const site = c.get('site');
  const data = await careerCached(site.id, ['form'], () => publicForm(site.id));
  if (!data) throw new AppError(404, 'NOT_FOUND', 'This website has no application form');
  return c.json({ success: true, data });
});

// POST /careers/applications — multipart, sent by the website's server (see applicantIp). 5 an hour per
// applicant IP (wrong requests count too), 3 a day per email, the body at most 6 MB (a 5 MB CV + the rest)
r.post(
  '/applications',
  rateLimit({
    name: 'career-apply',
    max: 5,
    windowMs: 3_600_000,
    key: (c) => `${c.get('site').id}:${applicantIp(c)}`,
  }),
  bodyLimit({
    maxSize: 6 * 1024 * 1024,
    onError: () => {
      throw new AppError(413, 'INVALID_FILE', 'The upload is too large', [
        { path: 'cv', message: 'At most 5 MB' },
      ]);
    },
  }),
  async (c) => {
    const site = c.get('site');
    if (!(c.req.header('content-type') ?? '').toLowerCase().startsWith('multipart/form-data'))
      throw badRequest('Send the application as multipart/form-data');
    let body: Record<string, string | File | (string | File)[]>;
    try {
      body = await c.req.parseBody();
    } catch {
      throw badRequest('The form could not be read');
    }

    // only the known keys; a key sent twice counts once (the last)
    const raw: Record<string, string | undefined> = {};
    for (const k of APPLICATION_KEYS) {
      const v = [body[k]].flat().at(-1);
      if (typeof v === 'string') raw[k] = v;
    }

    // a bot filled the honeypot: answer as if it worked, keep nothing
    if (raw.website?.trim()) {
      const ref = `EXP-${new Date().getUTCFullYear()}-${String(randomInt(1, 99_999)).padStart(5, '0')}`;
      return c.json({ success: true, data: { id: randomUUID(), reference: ref } }, 201);
    }

    const parsed = applicationFieldsSchema.safeParse(raw);
    const file = [body.cv].flat().at(-1);
    const cv: IncomingCv | null =
      file instanceof File && file.size > 0
        ? { name: file.name, bytes: Buffer.from(await file.arrayBuffer()) }
        : null;

    const data = await submitApplication({
      siteId: site.id,
      raw,
      fields: parsed.success ? parsed.data : null,
      fieldErrors: parsed.success
        ? []
        : parsed.error.issues.map((i) => ({ path: i.path.map(String).join('.'), message: i.message })),
      cv,
      ip: applicantIp(c),
      userAgent: c.req.header('user-agent') ?? null,
    });
    CareerMailer.dispatch(data.id); // the two emails, after the response
    return c.json({ success: true, data }, 201);
  },
);

export default r;
