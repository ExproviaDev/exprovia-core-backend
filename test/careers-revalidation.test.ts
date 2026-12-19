import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { eq, inArray, like } from 'drizzle-orm';
import { db } from '../src/config/db';
import { careerDepartments, careerJobs, sites } from '../src/db/schema';
import { closeExpired } from '../src/services/careerMaintenance.service';
import { ALL_TAGS } from '../src/services/revalidation.service';
import { adminReq, loginAs } from './helpers';

/* Which websites refresh what when careers change. Two QA websites answer on one small server. */

type Call = { site: string; tags: string[] };
const calls: Call[] = [];
const server = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const site = String(req.headers.authorization).replace('Bearer ', '');
    calls.push({ site, tags: JSON.parse(body).tags });
    res.end('{}');
  });
});

let hr = '';
let admin = '';
let dept = '';
let jobId = '';
/** careers: shows the job · plain: a website without careers */
const id = { careers: '', second: '', plain: '' };
const J = () => `/careers/jobs/${jobId}`;
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

/**
 * The calls this change makes to the QA websites. dispatch() does not wait for them, so a marker refresh
 * of the "plain" website is sent after it: calls go out in order of their own DB reads, so wait for the
 * expected number, then let the marker show that nothing else is on its way.
 */
async function callsOf(expected: number, change: () => unknown) {
  calls.length = 0;
  const res = await change();
  if (res instanceof Response) expect(res.ok, await res.clone().text()).toBe(true);
  const end = Date.now() + 3000;
  while (calls.length < expected && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
  await adminReq(admin, 'POST', `/revalidation/${id.plain}`, { tags: ['marker'] });
  return calls
    .filter((c) => !c.tags.includes('marker'))
    .map((c) => ({ site: c.site, tags: [...c.tags].sort() }))
    .sort((a, b) => a.site.localeCompare(b.site));
}

beforeAll(async () => {
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/revalidate`;
  hr = await loginAs('hr@exprovia.test');
  admin = await loginAs('admin@exprovia.test');
  for (const k of ['careers', 'second', 'plain'] as const) {
    const [s] = await db
      .insert(sites)
      .values({
        name: `QA ${k}`,
        slug: `qa-creval-${k}`,
        apiKeyHash: `hash-creval-${k}`.padEnd(64, '0'),
        apiKeyPrefix: 'qa_test',
        revalidationUrl: url,
        revalidationSecret: k,
      })
      .returning({ id: sites.id });
    id[k] = s!.id;
  }
  const [d] = await db
    .insert(careerDepartments)
    .values({ slug: 'qa-creval-dept', label: 'QA Reval' })
    .returning();
  dept = d!.id;
  const [j] = await db
    .insert(careerJobs)
    .values({
      slug: 'qa-creval-job',
      title: 'QA Reval',
      departmentId: dept,
      summary: 's',
      location: 'l',
      level: 'l',
      experience: 'e',
    })
    .returning();
  jobId = j!.id;
});

beforeEach(() => {
  calls.length = 0;
});

afterAll(async () => {
  await db.delete(careerJobs).where(like(careerJobs.slug, 'qa-creval-%'));
  await db.delete(careerDepartments).where(eq(careerDepartments.id, dept));
  await db.delete(sites).where(inArray(sites.id, Object.values(id))); // careers page and logs cascade
  await new Promise<void>((ok) => server.close(() => ok()));
});

const job = (slug: string) => ['career-job:' + slug, 'career-jobs', 'careers'];

describe('careers revalidation', () => {
  it('a draft refreshes nothing, even on a website', async () => {
    expect(await callsOf(0, () => adminReq(hr, 'PUT', `${J()}/sites`, { siteIds: [id.careers] }))).toEqual(
      [],
    );
    expect(await callsOf(0, () => adminReq(hr, 'PATCH', J(), { summary: 'draft text' }))).toEqual([]);
  });

  it('publish, a new slug (old and new tag), a list and its questions', async () => {
    const site = 'careers';
    expect(await callsOf(1, () => adminReq(hr, 'POST', `${J()}/publish`))).toEqual([
      { site, tags: job('qa-creval-job') },
    ]);
    expect(await callsOf(1, () => adminReq(hr, 'PATCH', J(), { slug: 'qa-creval-new' }))).toEqual([
      { site, tags: ['career-job:qa-creval-job', ...job('qa-creval-new')] },
    ]);
    const list = () => adminReq(hr, 'PUT', `${J()}/lists/about`, { items: ['One'] });
    expect(await callsOf(1, list)).toEqual([{ site, tags: job('qa-creval-new') }]);
    const questions = () => adminReq(hr, 'PUT', `${J()}/questions`, { items: [] });
    expect(await callsOf(1, questions)).toEqual([{ site, tags: job('qa-creval-new') }]);
  });

  it('moving it to another website refreshes the old one and the new one', async () => {
    const move = () => adminReq(hr, 'PUT', `${J()}/sites`, { siteIds: [id.second] });
    expect(await callsOf(2, move)).toEqual([
      { site: 'careers', tags: job('qa-creval-new') },
      { site: 'second', tags: job('qa-creval-new') },
    ]);
  });

  it('close refreshes; so does closing by itself past the closing day', async () => {
    const tags = job('qa-creval-new');
    expect(await callsOf(1, () => adminReq(hr, 'POST', `${J()}/close`))).toEqual([{ site: 'second', tags }]);
    await db
      .update(careerJobs)
      .set({ status: 'published', postedAt: day(-3), closesAt: day(-1) })
      .where(eq(careerJobs.id, jobId));
    expect(await callsOf(1, closeExpired)).toEqual([{ site: 'second', tags }]);
    expect(await callsOf(0, closeExpired)).toEqual([]);
  });

  it('a page or form change refreshes only that website', async () => {
    const only = [{ site: 'careers', tags: ['careers'] }];
    const page = () => adminReq(hr, 'PATCH', `/careers/page/${id.careers}`, { heroTitle: 'QA' });
    expect(await callsOf(1, page)).toEqual(only);
    const consent = () => adminReq(hr, 'POST', `/careers/form/${id.careers}/consent`, { text: 'QA' });
    expect(await callsOf(1, consent)).toEqual(only);
  });

  it('a department refreshes every website with careers, never one without', async () => {
    // "careers" has a careers page now, "second" has the job
    const rename = () => adminReq(hr, 'PATCH', `/careers/departments/${dept}`, { label: 'QA New' });
    expect(await callsOf(2, rename)).toEqual([
      { site: 'careers', tags: ['career-jobs', 'careers'] },
      { site: 'second', tags: ['career-jobs', 'careers'] },
    ]);
  });

  it('"refresh the whole site" adds the careers tags only where there are careers', async () => {
    await adminReq(admin, 'POST', `/revalidation/${id.careers}`, {});
    await adminReq(admin, 'POST', `/revalidation/${id.plain}`, {});
    expect(calls).toEqual([
      { site: 'careers', tags: [...ALL_TAGS, 'careers', 'career-jobs'] },
      { site: 'plain', tags: ALL_TAGS },
    ]);
  });
});
