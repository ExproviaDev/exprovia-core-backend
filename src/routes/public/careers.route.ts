import { Hono } from 'hono';
import { AppError } from '../../lib/errors';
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

export default r;
