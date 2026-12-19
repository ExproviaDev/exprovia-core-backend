import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq, like, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../src/config/db';
import { careerDepartments, careerJobs, careerJobSites, sites } from '../src/db/schema';
import { devKey } from '../src/db/seed';
import { KEY_MAIN, KEY_P1, adminReq, loginAs, publicGet } from './helpers';

/*
 * The website's contract (the careers spec, 2.2–2.4), strict: exactly these fields.
 */
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const cardShape = {
  slug: z.string().min(1),
  title: z.string().min(1),
  department: z.string().min(1),
  location: z.string(),
  workplace: z.enum(['Remote', 'Hybrid', 'On-site']),
  employment: z.enum(['Full-time', 'Part-time', 'Contract', 'Internship']),
  level: z.string(),
  experience: z.string(),
  salary: z.string().nullable(),
  baseSalary: z
    .object({
      currency: z.string().length(3),
      min: z.number().int(),
      max: z.number().int(),
      unit: z.enum(['HOUR', 'DAY', 'WEEK', 'MONTH', 'YEAR']),
    })
    .strict()
    .nullable(),
  jobLocation: z
    .object({ city: z.string().nullable(), region: z.string().nullable(), country: z.string().nullable() })
    .strict()
    .nullable(),
  timeZone: z.object({ id: z.string(), label: z.string() }).strict().nullable(),
  remoteCountries: z.array(z.string().length(2)),
  postedAt: day,
  closesAt: day.nullable(),
  status: z.enum(['open', 'closed']),
  daysLeft: z.number().int().min(0).nullable(),
  urgent: z.boolean(),
  summary: z.string(),
  skills: z.array(z.string()),
};
const jobCardSchema = z.object(cardShape).strict();
const jobPageSchema = z
  .object({
    ...cardShape,
    about: z.array(z.string()),
    responsibilities: z.array(z.string()),
    requirements: z.array(z.string()),
    niceToHave: z.array(z.string()),
    seo: z.object({ title: z.string(), description: z.string() }).strict(),
  })
  .strict();
const departmentsSchema = z
  .object({
    items: z.array(
      z
        .object({
          id: z.string(),
          label: z.string(),
          tone: z.enum(['p', 's', 't']),
          order: z.number().int(),
          openJobs: z.number().int().min(0),
        })
        .strict(),
    ),
  })
  .strict();

const ok = async (res: Response | Promise<Response>, status = 200) => {
  const r = await res;
  expect(r.status, await r.clone().text()).toBe(status);
  return r.json();
};
const pathsOf = async (res: Response) =>
  ((await res.clone().json()).error?.details ?? []).map((d: { path: string }) => d.path);
const board = async (query = '', key = KEY_MAIN) => (await ok(publicGet(`/careers/jobs${query}`, key))).data;
const utcDay = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

describe('careers: no jsonb', () => {
  it('no careers table has a json or jsonb column', async () => {
    const rows = await db.execute(sql`
      SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name LIKE 'career%'
        AND data_type IN ('jsonb', 'json')`);
    expect([...rows]).toEqual([]);
  });
});

describe('careers: roles', () => {
  it('HR and super admin manage careers; writer and lead manager may not', async () => {
    const hr = await loginAs('hr@exprovia.test');
    const admin = await loginAs('admin@exprovia.test');
    const writer = await loginAs('writer@exprovia.test');
    const leads = await loginAs('leads@exprovia.test');
    for (const path of ['/careers/jobs', '/careers/departments']) {
      expect((await adminReq(hr, 'GET', path)).status).toBe(200);
      expect((await adminReq(admin, 'GET', path)).status).toBe(200);
      expect((await adminReq(writer, 'GET', path)).status).toBe(403);
      expect((await adminReq(leads, 'GET', path)).status).toBe(403);
    }
    // HR sees the site names (for a job's Websites tab) but nothing else of the dashboard
    expect((await adminReq(hr, 'GET', '/site-options')).status).toBe(200);
    for (const path of [
      '/services',
      '/leads',
      '/users',
      '/sites',
      '/mappings?siteId=00000000-0000-0000-0000-000000000000',
    ])
      expect((await adminReq(hr, 'GET', path)).status, path).toBe(403);
  });

  it('a super admin can make an HR user', async () => {
    const admin = await loginAs('admin@exprovia.test');
    const res = await adminReq(admin, 'POST', '/users', {
      email: 'qa-hr@exprovia.test',
      name: 'QA HR',
      password: 'Qa-Hr-Password!2026',
      role: 'HR',
    });
    const body = await ok(res, 201);
    expect(body.data.role).toBe('HR');
    await adminReq(admin, 'DELETE', `/users/${body.data.id}`);
  });
});

describe('careers: public job board', () => {
  it('departments: every department in order, in the website shape', async () => {
    const data = (await ok(publicGet('/careers/departments', KEY_MAIN))).data;
    expect(departmentsSchema.parse(data).items.map((d) => d.id)).toEqual(
      expect.arrayContaining(['ai-engineering', 'engineering', 'design', 'delivery']),
    );
    expect(data.items[0].order).toBe(1);
    // openJobs is what the same filter finds, on each website
    for (const d of data.items as { id: string; openJobs: number }[])
      expect(d.openJobs, d.id).toBe((await board(`?department=${d.id}`)).total);
    const other = (await ok(publicGet('/careers/departments', KEY_P1))).data.items;
    expect(other.length).toBe(data.items.length);
    expect(other.every((d: { openJobs: number }) => d.openJobs === 0)).toBe(true);
  });

  it('lists the 7 demo jobs on exprovia-main, newest posted first, and none on portfolio-1', async () => {
    const data = await board();
    expect(data.total).toBe(7);
    expect(data.nextCursor).toBeNull();
    for (const item of data.items) jobCardSchema.parse(item);
    const posted = data.items.map((j: { postedAt: string }) => j.postedAt);
    expect(posted).toEqual([...posted].sort().reverse());
    expect(data.items[0].slug).toBe('ai-engineering-intern'); // posted 1 day ago
    expect((await board('', KEY_P1)).total).toBe(0);
  });

  it('filters by department, workplace, employment and q (title or skill), and leaves one out', async () => {
    const slugs = async (q: string) => (await board(q)).items.map((j: { slug: string }) => j.slug).sort();
    expect(await slugs('?department=design')).toEqual(['product-designer']);
    expect(await slugs('?workplace=Hybrid')).toEqual(['full-stack-engineer', 'technical-project-manager']);
    expect(await slugs('?employment=Internship')).toEqual(['ai-engineering-intern']);
    expect(await slugs('?q=designer')).toEqual(['product-designer']);
    expect(await slugs('?q=figma')).toEqual(['product-designer']); // a skill
    expect(await slugs('?department=ai-engineering&workplace=Remote&q=python')).toEqual([
      'ai-automation-engineer',
      'ai-engineering-intern',
      'senior-ai-engineer',
    ]);
    expect((await board('?exclude=product-designer')).total).toBe(6);
  });

  it('q looks in everything the card shows, word by word', async () => {
    type Card = Record<'title' | 'location' | 'workplace' | 'employment' | 'level' | 'department', string> & {
      slug: string;
      skills: string[];
    };
    const all: Card[] = (await board('?limit=100')).items;
    const labels = new Map(
      (await ok(publicGet('/careers/departments', KEY_MAIN))).data.items.map(
        (d: { id: string; label: string }) => [d.id, d.label],
      ),
    );
    const shown = (j: Card) =>
      [j.title, j.location, j.workplace, j.employment, j.level, labels.get(j.department), ...j.skills]
        .join(' | ')
        .toLowerCase();
    for (const q of [
      'remote',
      'on-site',
      'internship',
      'senior',
      'delivery',
      'python  REMOTE',
      'design figma',
    ]) {
      const want = all.filter((j) =>
        q
          .toLowerCase()
          .split(/\s+/)
          .every((w) => shown(j).includes(w)),
      );
      const found: Card[] = (await board(`?q=${encodeURIComponent(q)}`)).items;
      expect(
        found.map((j) => j.slug),
        q,
      ).toEqual(want.map((j) => j.slug));
    }
    expect((await board('?q=figma%20python')).total).toBe(0); // every word, not any
  });

  it('loads 12 at a time without a limit', async () => {
    const [job] = await db.select().from(careerJobs).where(eq(careerJobs.slug, 'product-designer'));
    const [site] = await db.select().from(sites).where(eq(sites.slug, 'portfolio-2'));
    const { id: _, ...row } = job!;
    const made = await db
      .insert(careerJobs)
      .values(
        Array.from({ length: 13 }, (_v, i) => ({ ...row, slug: `qa-page-${i}`, title: `QA Page ${i}` })),
      )
      .returning({ id: careerJobs.id });
    try {
      await db.insert(careerJobSites).values(made.map((j) => ({ jobId: j.id, siteId: site!.id })));
      const key = devKey('portfolio-2');
      const first = await board('?q=qa%20page', key);
      expect([first.items.length, first.total]).toEqual([12, 13]);
      const rest = await board(`?q=qa%20page&cursor=${first.nextCursor}`, key);
      expect([rest.items.length, rest.nextCursor]).toEqual([1, null]);
      const slugs = [...first.items, ...rest.items].map((j: { slug: string }) => j.slug);
      expect(new Set(slugs).size).toBe(13);
    } finally {
      await db.delete(careerJobs).where(like(careerJobs.slug, 'qa-page-%'));
    }
  });

  it('pages with a cursor: no job lost or repeated', async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const data: { items: { slug: string }[]; nextCursor: string | null } = await board(
        `?limit=3${cursor ? `&cursor=${cursor}` : ''}`,
      );
      expect(data.items.length).toBeLessThanOrEqual(3);
      seen.push(...data.items.map((j) => j.slug));
      cursor = data.nextCursor;
    } while (cursor);
    expect(seen.length).toBe(7);
    expect(new Set(seen).size).toBe(7);
  });

  it('sorts by newest, oldest, closing day and title, and pages the same way', async () => {
    type Card = { slug: string; title: string; postedAt: string; closesAt: string | null };
    for (const sort of ['newest', 'oldest', 'closing', 'title']) {
      const all: Card[] = (await board(`?sort=${sort}`)).items;
      const key = (j: Card) =>
        sort === 'title' ? j.title.toLowerCase() : sort === 'closing' ? (j.closesAt ?? '9999') : j.postedAt;
      const want = all.map(key).sort();
      expect(all.map(key), sort).toEqual(sort === 'newest' ? want.reverse() : want);
      const paged: string[] = [];
      let cursor: string | null = null;
      do {
        const data: { items: Card[]; nextCursor: string | null } = await board(
          `?sort=${sort}&limit=2${cursor ? `&cursor=${cursor}` : ''}`,
        );
        paged.push(...data.items.map((j) => j.slug));
        cursor = data.nextCursor;
      } while (cursor);
      expect(paged, sort).toEqual(all.map((j) => j.slug));
    }
    const { nextCursor } = await board('?limit=2');
    const other = await publicGet(`/careers/jobs?sort=title&cursor=${nextCursor}`, KEY_MAIN);
    expect(other.status).toBe(400);
    expect(await pathsOf(other)).toContain('cursor');
  });

  it('GET /careers/stats counts the open jobs of this website, and is all 0 without any', async () => {
    const all = await board('?limit=100');
    const uses = new Map<string, number>();
    for (const s of all.items.flatMap((j: { skills: string[] }) => j.skills))
      uses.set(s, (uses.get(s) ?? 0) + 1);
    const top = [...uses]
      .sort((a, b) => b[1] - a[1] || (a[0].toLowerCase() < b[0].toLowerCase() ? -1 : 1))
      .slice(0, 4);
    expect((await ok(publicGet('/careers/stats', KEY_MAIN))).data).toEqual({
      topSkills: top.map(([s]) => s),
      openJobs: all.total,
      hiringTeams: new Set(all.items.map((j: { department: string }) => j.department)).size,
      remoteJobs: all.items.filter((j: { workplace: string }) => j.workplace === 'Remote').length,
    });
    expect((await ok(publicGet('/careers/stats', KEY_P1))).data).toEqual({
      openJobs: 0,
      hiringTeams: 0,
      remoteJobs: 0,
      topSkills: [],
    });
  });

  it('SQL in a filter or the search is only text, and a NUL character is 400, never a 500', async () => {
    for (const bad of [
      "' OR '1'='1",
      "x'; DROP TABLE career_jobs; --",
      "%' UNION SELECT email FROM users --",
    ]) {
      const found = await ok(publicGet(`/careers/jobs?q=${encodeURIComponent(bad)}`, KEY_MAIN));
      expect(found.data.total, bad).toBe(0);
      for (const key of ['department', 'workplace', 'employment', 'sort', 'exclude', 'cursor'])
        expect(
          (await publicGet(`/careers/jobs?${key}=${encodeURIComponent(bad)}`, KEY_MAIN)).status,
          `${key}=${bad}`,
        ).toBe(400);
      const page = await publicGet(`/careers/jobs/${encodeURIComponent(bad)}`, KEY_MAIN);
      expect([400, 404]).toContain(page.status);
    }
    expect((await board('?q=%25%25')).total).toBe(0); // % is not a wildcard
    expect((await publicGet('/careers/jobs?q=ab%00', KEY_MAIN)).status).toBe(400);
    const nul = Buffer.from(
      JSON.stringify(['title', 'a\u0000', '00000000-0000-4000-8000-000000000000']),
    ).toString('base64url');
    expect((await publicGet(`/careers/jobs?sort=title&cursor=${nul}`, KEY_MAIN)).status).toBe(400);
    expect((await board()).total).toBe(7);
  });

  it('refuses a wrong filter, limit or cursor with 400 on that field', async () => {
    for (const [q, field] of [
      ['?workplace=remote', 'workplace'],
      ['?employment=Full time', 'employment'],
      ['?limit=101', 'limit'],
      ['?limit=0', 'limit'],
      ['?cursor=nope', 'cursor'],
      ['?sort=salary', 'sort'],
      ['?q=a', 'q'],
    ] as const) {
      const res = await publicGet(`/careers/jobs${q}`, KEY_MAIN);
      expect(res.status, q).toBe(400);
      expect(await pathsOf(res)).toContain(field);
    }
  });

  it('the job page: the full shape; unknown or another site → 404 JOB_NOT_FOUND', async () => {
    const page = (await ok(publicGet('/careers/jobs/senior-ai-engineer', KEY_MAIN))).data;
    jobPageSchema.parse(page);
    expect(page.baseSalary).toEqual({ currency: 'USD', min: 90000, max: 130000, unit: 'YEAR' });
    for (const [path, key] of [
      ['/careers/jobs/no-such-job', KEY_MAIN],
      ['/careers/jobs/senior-ai-engineer', KEY_P1],
    ] as const) {
      const res = await publicGet(path, key);
      expect(res.status).toBe(404);
      expect((await res.json()).error.code).toBe('JOB_NOT_FOUND');
    }
  });
});

describe('careers: job lifecycle in the dashboard', () => {
  let hr: string;
  let mainId: string;
  let deptId: string;
  let id: string;
  const SLUG = 'qa-careers-job';
  const job = (key = KEY_MAIN) => publicGet(`/careers/jobs/${SLUG}`, key);

  beforeAll(async () => {
    hr = await loginAs('hr@exprovia.test');
    const [main] = await db.select({ id: sites.id }).from(sites).where(eq(sites.slug, 'exprovia-main'));
    mainId = main!.id;
    const dept = await ok(
      adminReq(hr, 'POST', '/careers/departments', { slug: 'qa-dept', label: 'QA Department', tone: 's' }),
      201,
    );
    deptId = dept.data.id;
  });
  afterAll(async () => {
    await db.delete(careerJobs).where(like(careerJobs.slug, 'qa-%'));
    await db.delete(careerDepartments).where(like(careerDepartments.slug, 'qa-%'));
  });

  it('creates a draft, refuses a taken slug or unknown department', async () => {
    const created = await ok(
      adminReq(hr, 'POST', '/careers/jobs', { title: 'QA Engineer', slug: SLUG, departmentId: deptId }),
      201,
    );
    id = created.data.id;
    expect(created.data).toMatchObject({ status: 'draft', siteIds: [], skills: [] });

    const taken = await adminReq(hr, 'POST', '/careers/jobs', {
      title: 'X',
      slug: SLUG,
      departmentId: deptId,
    });
    expect(taken.status).toBe(409);
    expect(await pathsOf(taken)).toEqual(['slug']);
    const noDept = await adminReq(hr, 'POST', '/careers/jobs', {
      title: 'X',
      slug: 'qa-other',
      departmentId: '00000000-0000-0000-0000-000000000000',
    });
    expect(noDept.status).toBe(400);
    expect(await pathsOf(noDept)).toEqual(['departmentId']);
  });

  it('saves fields and lists, and checks they fit together', async () => {
    await ok(
      adminReq(hr, 'PATCH', `/careers/jobs/${id}`, {
        summary: 'Test the careers flow.',
        level: 'Mid-level',
        experience: '2+ years',
        workplace: 'on_site',
        employment: 'contract',
      }),
    );
    const half = await adminReq(hr, 'PATCH', `/careers/jobs/${id}`, {
      salaryType: 'amount',
      baseSalaryCurrency: 'USD',
    });
    expect(half.status).toBe(400);
    expect(await pathsOf(half)).toEqual(['baseSalaryUnit', 'baseSalaryMin', 'baseSalaryMax']);
    const fake = await adminReq(hr, 'PATCH', `/careers/jobs/${id}`, { closesAt: '2027-02-30' });
    expect(await pathsOf(fake)).toEqual(['closesAt']);

    await ok(adminReq(hr, 'PUT', `/careers/jobs/${id}/lists/skills`, { items: ['Vitest', 'Playwright'] }));
    await ok(adminReq(hr, 'PUT', `/careers/jobs/${id}/lists/about`, { items: ['Line one.', 'Line two.'] }));
    const dupSkill = await adminReq(hr, 'PUT', `/careers/jobs/${id}/lists/skills`, { items: ['Go', 'go'] });
    expect(dupSkill.status).toBe(400);
    expect((await adminReq(hr, 'PUT', `/careers/jobs/${id}/lists/hobbies`, { items: [] })).status).toBe(400);

    const full = (await ok(adminReq(hr, 'GET', `/careers/jobs/${id}`))).data;
    expect(full).toMatchObject({
      skills: ['Vitest', 'Playwright'],
      about: ['Line one.', 'Line two.'],
      workplace: 'on_site',
    });
  });

  it('makes the salary and location lines from what was picked', async () => {
    const patch = (body: object) => adminReq(hr, 'PATCH', `/careers/jobs/${id}`, body);
    const pay = {
      salaryType: 'amount',
      baseSalaryCurrency: 'USD',
      baseSalaryUnit: 'YEAR',
      baseSalaryMin: 90000,
      baseSalaryMax: 130000,
    };
    expect((await ok(patch(pay))).data.salary).toBe('$90k – $130k / year');
    const hourly = { baseSalaryUnit: 'HOUR', baseSalaryMin: 50, baseSalaryMax: 50 };
    expect((await ok(patch(hourly))).data.salary).toBe('$50 / hour');
    const bdt = {
      baseSalaryCurrency: 'BDT',
      baseSalaryUnit: 'MONTH',
      baseSalaryMin: 50500,
      baseSalaryMax: 80000,
    };
    expect((await ok(patch(bdt))).data.salary).toBe('BDT 50,500 – BDT 80,000 / month');
    expect(await pathsOf(await patch({ baseSalaryMin: 90000 }))).toEqual(['baseSalaryMax']);
    expect(await pathsOf(await patch({ baseSalaryCurrency: 'XXX' }))).toEqual(['baseSalaryCurrency']);
    const open = (await ok(patch({ salaryType: 'amount_negotiable' }))).data;
    expect(open.salary).toBe('BDT 50,500 – BDT 80,000 / month (negotiable)');
    expect(await pathsOf(await patch({ baseSalaryMin: null }))).toEqual(['baseSalaryMin']);
    // no amount: the numbers go
    const empty = {
      baseSalaryCurrency: null,
      baseSalaryUnit: null,
      baseSalaryMin: null,
      baseSalaryMax: null,
    };
    for (const [salaryType, salary] of [
      ['negotiable', 'Negotiable salary'],
      ['competitive', 'Competitive salary'],
      ['none', null],
    ])
      expect((await ok(patch({ salaryType }))).data).toMatchObject({ salaryType, salary, ...empty });
    expect(await pathsOf(await patch({ baseSalaryMin: 5 }))).toEqual(['salaryType']);
    expect(await pathsOf(await patch({ salaryType: 'huge' }))).toEqual(['salaryType']);

    const read = async () => (await ok(adminReq(hr, 'GET', `/careers/jobs/${id}`))).data;
    const dhaka = { city: 'Dhaka', region: 'Dhaka Division', country: 'BD' };
    await ok(patch({ workplace: 'remote', remoteCountries: ['us', 'bd'] }));
    expect(await read()).toMatchObject({
      location: 'United States, Bangladesh',
      remoteCountries: ['US', 'BD'],
      place: null,
    });
    await ok(patch({ remoteCountries: ['US', 'CA', 'GB', 'BD'] }));
    expect((await read()).location).toBe('United States, Canada and 2 more');
    // an office job has a city and no countries
    await ok(patch({ workplace: 'hybrid', place: dhaka }));
    expect(await read()).toMatchObject({ location: 'Dhaka, Bangladesh', remoteCountries: [], place: dhaka });
    await ok(patch({ workplace: 'remote' }));
    expect(await read()).toMatchObject({ location: 'Anywhere', place: null });
    const austin = { city: 'Austin', region: 'TX', country: 'US' };
    expect((await ok(patch({ workplace: 'on_site', place: austin }))).data.location).toBe('Austin, TX');

    // the time zone is part of the line, and goes with it
    const zoned = (await ok(patch({ timeZone: 'America/Chicago' }))).data;
    expect(zoned.location).toBe('Austin, TX (US Central Time, UTC-6/-5)');
    await ok(patch({ workplace: 'remote', timeZone: 'Asia/Dhaka' }));
    expect((await read()).location).toBe('Anywhere (Bangladesh Time, UTC+6)');
    const cleared = await ok(patch({ workplace: 'on_site', place: austin, timeZone: '' }));
    expect(cleared.data).toMatchObject({ location: 'Austin, TX', timeZone: null });
    expect(await pathsOf(await patch({ timeZone: 'Mars/Base' }))).toEqual(['timeZone']);

    expect(await pathsOf(await patch({ place: { city: 'Nowhere', region: null, country: 'US' } }))).toEqual([
      'place',
    ]);
    expect(await pathsOf(await patch({ remoteCountries: ['ZZ'] }))).toEqual(['remoteCountries.0']);
    expect(await pathsOf(await patch({ level: 'Wizard' }))).toEqual(['level']);
    // made by the server: sending them alone changes nothing
    for (const body of [{ location: 'x' }, { salary: 'x' }, { postedAt: '2020-01-01' }])
      expect((await patch(body)).status).toBe(400);
  });

  it('searches cities and lists countries for the picker, for HR only', async () => {
    const find = async (q: string) =>
      (await ok(adminReq(hr, 'GET', `/careers/places?q=${encodeURIComponent(q)}`))).data as {
        label: string;
      }[];
    expect((await find('aus'))[0]).toBeDefined();
    expect((await find('austin'))[0]!.label).toBe('Austin, TX, United States');
    expect((await find('austin texas'))[0]!.label).toBe('Austin, TX, United States');
    expect((await find('dhaka'))[0]!.label).toBe('Dhaka, Dhaka Division, Bangladesh');
    expect((await find('SÃO paulo'))[0]!.label).toContain('São Paulo');
    expect(await find("' OR 1=1 --")).toEqual([]);
    const countries = (await ok(adminReq(hr, 'GET', '/careers/places/countries'))).data;
    expect(countries).toContainEqual({ code: 'BD', name: 'Bangladesh' });
    const writer = await loginAs('writer@exprovia.test');
    expect((await adminReq(writer, 'GET', '/careers/places?q=dhaka')).status).toBe(403);
  });

  it('is on the website while published and on its site, and closed for 30 days after its closing day', async () => {
    expect((await job()).status).toBe(404); // a draft
    await ok(adminReq(hr, 'PUT', `/careers/jobs/${id}/sites`, { siteIds: [mainId] }));
    expect((await job()).status).toBe(404); // still a draft

    const published = await ok(adminReq(hr, 'POST', `/careers/jobs/${id}/publish`));
    expect(published.data.postedAt).toBe(utcDay());
    const page = (await ok(job())).data;
    jobPageSchema.parse(page);
    expect(page).toMatchObject({ workplace: 'On-site', employment: 'Contract', department: 'qa-dept' });
    expect((await job(KEY_P1)).status).toBe(404);

    await ok(adminReq(hr, 'PATCH', `/careers/jobs/${id}`, { timeZone: 'Asia/Dhaka' }));
    expect((await ok(job())).data.timeZone).toEqual({ id: 'Asia/Dhaka', label: 'Bangladesh Time, UTC+6' });

    // a save clears the cache at once
    await ok(adminReq(hr, 'PATCH', `/careers/jobs/${id}`, { title: 'QA Engineer II' }));
    expect((await ok(job())).data.title).toBe('QA Engineer II');

    // open through its closing day (UTC), closed the day after
    await ok(adminReq(hr, 'PATCH', `/careers/jobs/${id}`, { closesAt: utcDay(5) }));
    expect((await ok(job())).data).toMatchObject({ status: 'open', daysLeft: 5 });
    await ok(adminReq(hr, 'PATCH', `/careers/jobs/${id}`, { closesAt: utcDay() }));
    expect((await ok(job())).data).toMatchObject({ status: 'open', daysLeft: 0 });
    await db
      .update(careerJobs)
      .set({ postedAt: utcDay(-3), closesAt: utcDay(-1) })
      .where(eq(careerJobs.id, id));
    await adminReq(hr, 'PATCH', `/careers/jobs/${id}`, { urgent: true }); // clears the cache
    const over = (await ok(job())).data;
    jobPageSchema.parse(over);
    expect(over).toMatchObject({ status: 'closed', daysLeft: 0 });
    expect((await board('?q=qa engineer')).total).toBe(0);
    const { openJobs } = (await ok(publicGet('/careers/stats', KEY_MAIN))).data;
    const open = (await board('?limit=100')).items.map((j: { slug: string }) => j.slug);
    expect(openJobs).toBe(open.length);
    for (const sort of ['newest', 'oldest', 'closing', 'title']) {
      // the closed one comes last in every sort, also page by page
      const slugs: string[] = [];
      let cursor: string | null = null;
      do {
        const page: { items: { slug: string; status: string }[]; nextCursor: string | null } = await board(
          `?closed=true&limit=3&sort=${sort}${cursor ? `&cursor=${cursor}` : ''}`,
        );
        slugs.push(...page.items.map((j) => j.slug));
        cursor = page.nextCursor;
      } while (cursor);
      expect(slugs.at(-1), sort).toBe(over.slug);
      expect(slugs.slice(0, -1).sort(), sort).toEqual([...open].sort());
    }
    // closed by the 15-minute job it looks the same; 30 days later, or closed by HR, it is gone
    const set = async (v: Partial<typeof careerJobs.$inferInsert>) => {
      await db.update(careerJobs).set(v).where(eq(careerJobs.id, id));
      await ok(adminReq(hr, 'PATCH', `/careers/jobs/${id}`, { urgent: true })); // clears the cache
      return job();
    };
    const shut = { status: 'closed', closedReason: 'expired' } as const;
    expect((await ok(set(shut))).data.status).toBe('closed');
    expect((await set({ postedAt: utcDay(-40), closesAt: utcDay(-30) })).status).toBe(200);
    expect((await set({ closesAt: utcDay(-31) })).status).toBe(404);
    expect((await set({ closesAt: utcDay(-1), closedReason: 'manual' })).status).toBe(404);
    await set({ status: 'published', closedReason: null });
    // publishing again with a closing day in the past is refused
    const past = await adminReq(hr, 'POST', `/careers/jobs/${id}/publish`);
    expect(await pathsOf(past)).toEqual(['closesAt']);

    await ok(adminReq(hr, 'PATCH', `/careers/jobs/${id}`, { closesAt: null }));
    expect((await job()).status).toBe(200);
    const closed = await ok(adminReq(hr, 'POST', `/careers/jobs/${id}/close`));
    expect(closed.data).toMatchObject({ status: 'closed', closedReason: 'manual' });
    expect((await job()).status).toBe(404);
    expect((await adminReq(hr, 'POST', `/careers/jobs/${id}/close`)).status).toBe(409);

    // the posted date is the day it is published: again live after closing, it is posted today
    await db
      .update(careerJobs)
      .set({ postedAt: utcDay(-30) })
      .where(eq(careerJobs.id, id));
    const reopened = await ok(adminReq(hr, 'POST', `/careers/jobs/${id}/publish`));
    expect(reopened.data.postedAt).toBe(utcDay());
    // a live job needs its city
    const noCity = await adminReq(hr, 'PATCH', `/careers/jobs/${id}`, { place: null });
    expect(await pathsOf(noCity)).toEqual(['place']);
    await ok(adminReq(hr, 'POST', `/careers/jobs/${id}/close`));
  });

  it('publishing needs the basic fields', async () => {
    const bare = await ok(
      adminReq(hr, 'POST', '/careers/jobs', { title: 'QA Bare', slug: 'qa-bare-job', departmentId: deptId }),
      201,
    );
    const publish = () => adminReq(hr, 'POST', `/careers/jobs/${bare.data.id}/publish`);
    const res = await publish();
    expect(res.status).toBe(400);
    expect(await pathsOf(res)).toEqual(['summary', 'level', 'experience']); // remote: anywhere
    // an old remote draft without a location line is not stuck: the line is made now
    await db.update(careerJobs).set({ location: '' }).where(eq(careerJobs.id, bare.data.id));
    expect(await pathsOf(await publish())).toEqual(['summary', 'level', 'experience']);
    await ok(adminReq(hr, 'PATCH', `/careers/jobs/${bare.data.id}`, { workplace: 'hybrid' }));
    expect(await pathsOf(await publish())).toEqual(['summary', 'place', 'level', 'experience']);
    // a never-published draft can be deleted
    await ok(adminReq(hr, 'DELETE', `/careers/jobs/${bare.data.id}`));
  });

  it('duplicates a job as a draft with its lists, but no websites', async () => {
    const copy = await ok(adminReq(hr, 'POST', `/careers/jobs/${id}/duplicate`, {}), 201);
    expect(copy.data).toMatchObject({
      slug: `${SLUG}-copy`,
      title: 'QA Engineer II (copy)',
      status: 'draft',
      siteIds: [],
      skills: ['Vitest', 'Playwright'],
      postedAt: null,
    });
    const again = await ok(adminReq(hr, 'POST', `/careers/jobs/${id}/duplicate`, {}), 201);
    expect(again.data.slug).toBe(`${SLUG}-copy-2`);
  });

  it('a published job cannot be deleted; a used department cannot be deleted', async () => {
    expect((await adminReq(hr, 'DELETE', `/careers/jobs/${id}`)).status).toBe(409);
    const res = await adminReq(hr, 'DELETE', `/careers/departments/${deptId}`);
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('DEPARTMENT_IN_USE');
  });

  it('lists jobs for the dashboard, archived only when asked', async () => {
    const list = await ok(adminReq(hr, 'GET', '/careers/jobs?q=qa-careers'));
    expect(list.data.map((j: { slug: string }) => j.slug)).toContain(SLUG);
    await ok(adminReq(hr, 'POST', `/careers/jobs/${id}/archive`));
    const after = await ok(adminReq(hr, 'GET', '/careers/jobs?q=qa-careers-job'));
    expect(after.data.map((j: { slug: string }) => j.slug)).not.toContain(SLUG);
    const archived = await ok(adminReq(hr, 'GET', '/careers/jobs?status=archived'));
    expect(archived.data.map((j: { slug: string }) => j.slug)).toContain(SLUG);
  });
});
