import { Hono } from 'hono';
import { AppError } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { jobSlugParam, publicJobsQuery } from '../../validators/career.validator';
import { careerCached } from '../../services/careerCache';
import { careerStats, departmentList, jobBoardPage, jobPage } from '../../services/careerJobList.service';
import type { AppEnv } from '../../types';

// The website's /careers and /careers/<slug> (the careers spec, part 2). Only this website's jobs.
const r = new Hono<AppEnv>();

// GET /careers/departments — the job board's tabs
r.get('/departments', async (c) => {
  const site = c.get('site');
  return c.json({ success: true, data: await careerCached(site.id, ['departments'], departmentList) });
});

// GET /careers/jobs?department=&workplace=&employment=&q=&exclude=&closed=&sort=&limit=&cursor=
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
    `s=${q.sort}`,
    `o=${q.closed ? 'all' : 'open'}`,
    String(q.limit),
    c.req.query('cursor') ?? 'first',
  ];
  const data = await careerCached(site.id, parts, () => jobBoardPage(site.id, q), true);
  return c.json({ success: true, data });
});

// GET /careers/jobs/:slug — status closed for 30 days after its closing day; 404 JOB_NOT_FOUND
// when it is a draft, closed by HR, over for longer, or not here
r.get('/jobs/:slug', validate('param', jobSlugParam), async (c) => {
  const site = c.get('site');
  const { slug } = c.req.valid('param');
  const data = await careerCached(site.id, ['job', slug], () => jobPage(site.id, slug), true);
  if (!data) throw new AppError(404, 'JOB_NOT_FOUND', 'There is no such job here');
  return c.json({ success: true, data });
});

// GET /careers/stats — the numbers of the hero, counted from the open jobs (so daily)
r.get('/stats', async (c) => {
  const site = c.get('site');
  const data = await careerCached(site.id, ['stats'], () => careerStats(site.id), true);
  return c.json({ success: true, data });
});

export default r;
