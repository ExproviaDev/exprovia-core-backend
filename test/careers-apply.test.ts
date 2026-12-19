import { createServer, type Server } from 'node:net';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq, like, sql } from 'drizzle-orm';
import { db } from '../src/config/db';
import { devKey } from '../src/db/seed';
import {
  careerApplicationAnswers,
  careerApplicationEvents,
  careerApplications,
  careerDepartments,
  careerJobs,
  careerJobSites,
  careerQuestionOptions,
  careerQuestions,
  sites,
} from '../src/db/schema';
import { app } from '../src/app';
import { checkCv, cleanCvName, zipEntryNames } from '../src/lib/careerFile';
import { memoryStorage, setCvStorage, diskStorage } from '../src/services/cvStorage.service';
import {
  clamav,
  ScanUnavailableError,
  setVirusScanner,
  type ScanResult,
} from '../src/services/virusScan.service';
import { KEY_MAIN, KEY_P1, adminReq, loginAs } from './helpers';

/*
 * POST /public/careers/applications: the careers plan §5. Every abuse in its table has a test here.
 * The CV store is the memory driver and the virus scan a fake, so nothing touches a disk or clamd
 * (the clamd protocol itself is tested against a tiny fake server at the end).
 */

const KEY_P2 = devKey('portfolio-2'); // a website with no jobs
const storage = memoryStorage();
let scanResult: ScanResult | 'down' = { clean: true };
const scanned: number[] = [];

// ── files ──
const PDF = Buffer.from('%PDF-1.7\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF');
const DOC = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(64)]);
/** A zip with these entry names (stored, one byte each): enough for the central-directory check */
function zip(names: string[]) {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const n of names) {
    const name = Buffer.from(n);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt32LE(1, 18);
    local.writeUInt32LE(1, 22);
    local.writeUInt16LE(name.length, 26);
    const part = Buffer.concat([local, name, Buffer.from('x')]);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt32LE(1, 20);
    central.writeUInt32LE(1, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([central, name]));
    locals.push(part);
    offset += part.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(names.length, 8);
  end.writeUInt16LE(names.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
const DOCX = zip(['[Content_Types].xml', '_rels/.rels', 'word/document.xml']);
const DOCM = zip(['[Content_Types].xml', 'word/document.xml', 'word/vbaProject.bin']);
const PLAIN_ZIP = zip(['notes.txt']);
const EXE = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200)]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

// ── requests ──
let ipSeq = 0;
/** a new applicant IP per request (the website server's IP is always the last one) */
const nextIp = () => `198.51.100.${(ipSeq = (ipSeq % 250) + 1)}, 10.0.0.2`;
let mailSeq = 0;
const nextEmail = () => `qa-apply-${++mailSeq}@example.test`;

type Opts = {
  cv?: { bytes: Buffer; name: string } | null;
  key?: string;
  xff?: string;
  extra?: Record<string, string>;
};
function apply(fields: Record<string, string>, o: Opts = {}) {
  const form = new FormData();
  for (const [k, v] of Object.entries({ ...fields, ...o.extra })) form.append(k, v);
  const cv = o.cv === undefined ? { bytes: PDF, name: 'My CV.pdf' } : o.cv;
  if (cv) form.append('cv', new File([new Uint8Array(cv.bytes)], cv.name));
  return app.request('/api/v1/public/careers/applications', {
    method: 'POST',
    headers: {
      'x-site-key': o.key ?? KEY_MAIN,
      'x-forwarded-for': o.xff ?? nextIp(),
      'user-agent': 'qa-test',
    },
    body: form,
  });
}
const base = (job: string | null, email = nextEmail()) => ({
  ...(job ? { job } : {}),
  fullName: 'Qa Applicant',
  email,
  consent: 'true',
});
const body = async (res: Response) => res.clone().json();
const expectStatus = async (res: Response, status: number) => {
  expect(res.status, await res.clone().text()).toBe(status);
  return body(res);
};

// ── data ──
let mainId = '';
let p1Id = '';
const today = () => new Date().toISOString().slice(0, 10);
const yesterday = () => new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
const jobs: Record<string, string> = {};

async function addJob(slug: string, v: Partial<typeof careerJobs.$inferInsert>, siteIds: string[]) {
  const [d] = await db.select().from(careerDepartments).where(eq(careerDepartments.slug, 'qa-apply-dept'));
  const [j] = await db
    .insert(careerJobs)
    .values({ slug, title: `QA ${slug}`, departmentId: d!.id, status: 'published', postedAt: today(), ...v })
    .returning();
  if (siteIds.length)
    await db.insert(careerJobSites).values(siteIds.map((siteId) => ({ jobId: j!.id, siteId })));
  jobs[slug] = j!.id;
  return j!;
}

beforeAll(async () => {
  setCvStorage(storage);
  setVirusScanner({
    scan: async (bytes) => {
      scanned.push(bytes.length);
      if (scanResult === 'down') throw new ScanUnavailableError('clamd is down');
      return scanResult;
    },
  });
  const all = await db.select().from(sites);
  mainId = all.find((s) => s.slug === 'exprovia-main')!.id;
  p1Id = all.find((s) => s.slug === 'portfolio-1')!.id;
  await db.insert(careerDepartments).values({ slug: 'qa-apply-dept', label: 'QA Apply' });
  await addJob('qa-apply-open', {}, [mainId]);
  await addJob('qa-apply-today', { closesAt: today() }, [mainId]);
  await addJob('qa-apply-yesterday', { postedAt: yesterday(), closesAt: yesterday() }, [mainId]);
  await addJob('qa-apply-draft', { status: 'draft' }, [mainId]);
  await addJob('qa-apply-closed', { status: 'closed' }, [mainId]);
  await addJob('qa-apply-p1', {}, [p1Id]);
  const quiz = await addJob('qa-apply-quiz', {}, [mainId]);
  const [years, stack] = await db
    .insert(careerQuestions)
    .values([
      {
        jobId: quiz.id,
        position: 0,
        key: 'years',
        label: 'Years of experience',
        type: 'number',
        required: true,
      },
      { jobId: quiz.id, position: 1, key: 'stack', label: 'Your stack', type: 'checkbox', required: false },
      {
        jobId: quiz.id,
        position: 2,
        key: 'relocate',
        label: 'Can you relocate?',
        type: 'yesno',
        required: false,
      },
    ])
    .returning();
  void years;
  await db
    .insert(careerQuestionOptions)
    .values(['Node', 'Python', 'Go'].map((label, position) => ({ questionId: stack!.id, position, label })));
});

afterAll(async () => {
  await db.delete(careerApplications).where(like(careerApplications.emailKey, 'qa-%'));
  await db.delete(careerJobs).where(like(careerJobs.slug, 'qa-apply-%'));
  await db.delete(careerDepartments).where(eq(careerDepartments.slug, 'qa-apply-dept'));
  setCvStorage(undefined);
  setVirusScanner(undefined);
});

const rowOf = async (id: string) => {
  const [a] = await db.select().from(careerApplications).where(eq(careerApplications.id, id));
  return a!;
};

describe('a good application', () => {
  it('201 with a reference; the job title comes from the DB, never from the form', async () => {
    const res = await apply(
      {
        ...base('qa-apply-quiz'),
        jobTitle: 'CEO of Everything',
        phone: '+1 (555) 123-4567',
        linkedinUrl: 'https://linkedin.com/in/qa',
        coverLetter: 'Hello',
        answers: JSON.stringify({
          years: 4,
          stack: ['Go', 'Node'],
          relocate: true,
          'not-a-question': 'x',
        }),
      },
      { cv: { bytes: PDF, name: '../../etc/My  CV<>.exe.pdf' }, extra: { salary: 'lots', role: 'admin' } },
    );
    const { data } = await expectStatus(res, 201);
    expect(data).toEqual({ id: expect.any(String), reference: expect.stringMatching(/^EXP-\d{4}-\d{5}$/) });

    const a = await rowOf(data.id);
    expect(a).toMatchObject({
      kind: 'job',
      jobId: jobs['qa-apply-quiz'],
      jobTitleAtApply: 'QA qa-apply-quiz',
      jobSlugAtApply: 'qa-apply-quiz',
      phone: '+1 (555) 123-4567',
      cvMime: 'application/pdf',
      cvSize: PDF.length,
      status: 'new',
      ipAddress: '198.51.100.' + String(ipSeq),
      userAgent: 'qa-test',
    });
    expect(a.cvOriginalName).toBe('My CV.exe.pdf');
    expect(a.cvStorageKey).toMatch(/^cv\/[0-9a-f-]{36}\.pdf$/);
    expect(storage.files.get(a.cvStorageKey)?.equals(PDF)).toBe(true);
    expect(a.consentAt).toBeInstanceOf(Date);

    const answers = await db
      .select()
      .from(careerApplicationAnswers)
      .where(eq(careerApplicationAnswers.applicationId, data.id))
      .orderBy(careerApplicationAnswers.position, careerApplicationAnswers.value);
    // the job's questions; checkbox: one row per option, in the options' order
    expect(answers.map((r) => [r.questionKey, r.value])).toEqual([
      ['years', '4'],
      ['stack', 'Go'],
      ['stack', 'Node'],
      ['relocate', 'yes'],
    ]);
    const events = await db
      .select()
      .from(careerApplicationEvents)
      .where(eq(careerApplicationEvents.applicationId, data.id));
    expect(events.map((e) => e.kind)).toEqual(['created']);

    // both emails go after the response (dev: logged and marked sent)
    await expect.poll(async () => (await rowOf(data.id)).teamNotifiedAt, { timeout: 3000 }).not.toBeNull();
    expect((await rowOf(data.id)).candidateNotifiedAt).not.toBeNull();
  });

  it('references count up within the year', async () => {
    const one = await expectStatus(await apply(base('qa-apply-open')), 201);
    const two = await expectStatus(await apply(base('qa-apply-open')), 201);
    const n = (r: string) => Number(r.split('-')[2]);
    expect(n(two.data.reference)).toBe(n(one.data.reference) + 1);
  });

  it('an open application: open-application or no job, only on a website with careers', async () => {
    const a = await expectStatus(await apply(base('open-application')), 201);
    expect(await rowOf(a.data.id)).toMatchObject({ kind: 'open', jobId: null, jobTitleAtApply: null });
    await expectStatus(await apply(base(null)), 201);
    expect((await body(await apply(base(null), { key: KEY_P2 }))).error.code).toBe('JOB_CLOSED');
  });

  it('every field at its longest, and the longest job slug, fit the columns', async () => {
    const slug = `qa-apply-${'s'.repeat(151)}`;
    await addJob(slug, { title: 'T'.repeat(200) }, [mainId]);
    const url = `https://example.com/${'u'.repeat(480)}`;
    const sent = {
      fullName: 'ñ'.repeat(255),
      phone: '+'.padEnd(30, '1'),
      location: 'ঢ'.repeat(255),
      linkedinUrl: url,
      portfolioUrl: url,
      coverLetter: 'Line one\nLine two 🙂 '.padEnd(5000, 'x'),
    };
    const { data } = await expectStatus(await apply({ ...base(slug), ...sent }), 201);
    expect(await rowOf(data.id)).toMatchObject({ ...sent, jobSlugAtApply: slug });
  });

  it('a Word file: DOCX and DOC, typed from their bytes', async () => {
    const x = await expectStatus(
      await apply(base('qa-apply-open'), { cv: { bytes: DOCX, name: 'cv.pdf' } }),
      201,
    );
    expect(await rowOf(x.data.id)).toMatchObject({
      cvMime: expect.stringContaining('wordprocessingml'),
      cvOriginalName: 'cv.docx',
    });
    const d = await expectStatus(await apply(base('qa-apply-open'), { cv: { bytes: DOC, name: 'cv' } }), 201);
    expect(await rowOf(d.data.id)).toMatchObject({ cvMime: 'application/msword', cvOriginalName: 'cv.doc' });
  });
});

describe('the job must be open here', () => {
  it.each([
    ['draft', 'qa-apply-draft'],
    ['closed', 'qa-apply-closed'],
    ['past its closing day (UTC)', 'qa-apply-yesterday'],
    ['unknown', 'qa-apply-nope'],
    ['on another website only', 'qa-apply-p1'],
    ['not a slug', '../../admin'],
  ])('%s → 404 JOB_CLOSED, nothing kept', async (_, slug) => {
    const before = storage.files.size;
    const res = await apply(base(slug));
    expect(res.status).toBe(404);
    expect((await body(res)).error.code).toBe('JOB_CLOSED');
    expect(storage.files.size).toBe(before);
  });

  it('closing today is still open', async () => {
    await expectStatus(await apply(base('qa-apply-today')), 201);
  });

  it('a job of another website → 404 there too', async () => {
    const res = await apply(base('qa-apply-open'), { key: KEY_P1 });
    expect((await body(res)).error.code).toBe('JOB_CLOSED');
  });

  it('a wrong site key → 403', async () => {
    expect((await apply(base('qa-apply-open'), { key: 'nope' })).status).toBe(403);
  });

  it('HR closing the job while someone applies: one of the two wins, never half', async () => {
    const hr = await loginAs('admin@exprovia.test');
    const race = await addJob('qa-apply-race', {}, [mainId]);
    const [closed, applied] = await Promise.all([
      adminReq(hr, 'POST', `/careers/jobs/${race.id}/close`),
      apply(base('qa-apply-race')),
    ]);
    expect(closed.status).toBe(200);
    expect([201, 404]).toContain(applied.status);
    const rows = await db.select().from(careerApplications).where(eq(careerApplications.jobId, race.id));
    expect(rows.length).toBe(applied.status === 201 ? 1 : 0);
    // and after the close, never
    expect((await apply(base('qa-apply-race'))).status).toBe(404);
  });
});

describe('duplicates and limits', () => {
  it('the same email and job within 30 days → 409 (case and spaces do not matter); the CV is removed', async () => {
    const email = nextEmail();
    await expectStatus(await apply(base('qa-apply-open', email)), 201);
    const before = storage.files.size;
    const again = await apply(base('qa-apply-open', `  ${email.toUpperCase()} `));
    expect(again.status).toBe(409);
    expect((await body(again)).error.code).toBe('DUPLICATE_APPLICATION');
    expect(storage.files.size).toBe(before);
    // another job is fine
    await expectStatus(await apply(base('qa-apply-today', email)), 201);
  });

  it('after 30 days the same email may apply again', async () => {
    const email = nextEmail();
    const first = await expectStatus(await apply(base('qa-apply-open', email)), 201);
    await db
      .update(careerApplications)
      .set({ createdAt: sql`now() - interval '31 days'` })
      .where(eq(careerApplications.id, first.data.id));
    await expectStatus(await apply(base('qa-apply-open', email)), 201);
  });

  it('two identical requests at once: one 201, one 409', async () => {
    const email = nextEmail();
    const results = await Promise.all([
      apply(base('qa-apply-open', email)),
      apply(base('qa-apply-open', email)),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it('a 4th application from one email in a day → 429 with Retry-After', async () => {
    const email = nextEmail();
    for (const job of ['qa-apply-open', 'qa-apply-today', 'open-application'])
      await expectStatus(await apply(base(job, email)), 201);
    const res = await apply(base('qa-apply-quiz', email), { extra: { answers: '{"years":1}' } });
    expect(res.status).toBe(429);
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(80_000);
    expect((await body(res)).error.code).toBe('RATE_LIMITED');
  });

  it('applications to four jobs at once from one email: three pass, never four', async () => {
    const email = nextEmail();
    const res = await Promise.all([
      apply(base('qa-apply-open', email)),
      apply(base('qa-apply-today', email)),
      apply(base('qa-apply-quiz', email), { extra: { answers: '{"years":1}' } }),
      apply(base(null, email)),
    ]);
    expect(res.map((r) => r.status).sort()).toEqual([201, 201, 201, 429]);
  });

  it('the 6th request in an hour from one applicant IP → 429, wrong requests count too', async () => {
    const xff = '192.0.2.77, 10.0.0.2';
    for (let i = 0; i < 5; i++) expect((await apply({ fullName: 'x' }, { xff })).status).toBe(400);
    const sixth = await apply(base('qa-apply-open'), { xff });
    expect(sixth.status).toBe(429);
    expect(Number(sixth.headers.get('retry-after'))).toBeGreaterThan(0);
    // the applicant's IP is the one before the website server's: another applicant behind the same server is fine
    await expectStatus(await apply(base('qa-apply-open'), { xff: '192.0.2.78, 10.0.0.2' }), 201);
  });
});

describe('the CV file', () => {
  it.each([
    ['an exe named .pdf', EXE, 'cv.pdf'],
    ['a picture', PNG, 'cv.png'],
    ['a plain zip', PLAIN_ZIP, 'cv.docx'],
    ['a Word file with macros', DOCM, 'cv.docx'],
  ])('%s → 415 INVALID_FILE, never scanned or kept', async (_, bytes, name) => {
    const before = storage.files.size;
    const scans = scanned.length;
    const res = await apply(base('qa-apply-open'), { cv: { bytes, name } });
    expect(res.status).toBe(415);
    expect((await body(res)).error).toMatchObject({
      code: 'INVALID_FILE',
      fields: { cv: expect.any(String) },
    });
    expect(storage.files.size).toBe(before);
    expect(scanned.length).toBe(scans);
  });

  it('larger than 5 MB → 413; a body over 6 MB → 413 before it is read', async () => {
    const big = Buffer.concat([PDF, Buffer.alloc(5 * 1024 * 1024)]);
    const res = await apply(base('qa-apply-open'), { cv: { bytes: big, name: 'big.pdf' } });
    expect(res.status).toBe(413);
    expect((await body(res)).error.code).toBe('INVALID_FILE');
    const huge = Buffer.concat([PDF, Buffer.alloc(6 * 1024 * 1024 + 10)]);
    const res2 = await apply(base('qa-apply-open'), { cv: { bytes: huge, name: 'huge.pdf' } });
    expect(res2.status).toBe(413);
  });

  it('a real-size CV (2 MB) is taken', async () => {
    const cv = Buffer.concat([PDF, Buffer.alloc(2 * 1024 * 1024)]);
    await expectStatus(await apply(base('qa-apply-open'), { cv: { bytes: cv, name: 'cv.pdf' } }), 201);
  });

  it('no CV → 400 at cv', async () => {
    const res = await apply(base('qa-apply-open'), { cv: null });
    expect(res.status).toBe(400);
    expect((await body(res)).error.fields).toEqual({ cv: 'Attach your CV' });
  });

  it('a virus → 415, nothing kept', async () => {
    scanResult = { clean: false, virus: 'Eicar-Test-Signature' };
    const before = storage.files.size;
    const res = await apply(base('qa-apply-open'));
    scanResult = { clean: true };
    expect(res.status).toBe(415);
    expect((await body(res)).error.message).toMatch(/virus/);
    expect(storage.files.size).toBe(before);
  });

  it('the virus scan down → 503, never taken unscanned', async () => {
    scanResult = 'down';
    const res = await apply(base('qa-apply-open'));
    scanResult = { clean: true };
    expect(res.status).toBe(503);
    expect((await body(res)).error.code).toBe('SERVICE_UNAVAILABLE');
  });

  it('no CV storage set up → 503', async () => {
    setCvStorage(null);
    const res = await apply(base('qa-apply-open'));
    setCvStorage(storage);
    expect(res.status).toBe(503);
  });
});

describe('the fields', () => {
  it('every problem at once, by path, with fields beside details', async () => {
    const res = await apply(
      {
        job: 'qa-apply-quiz',
        fullName: 'Q',
        email: 'not-an-email',
        phone: 'call me',
        linkedinUrl: 'javascript:alert(1)',
        portfolioUrl: `https://example.com/${'a'.repeat(500)}`,
        consent: 'false',
        answers: JSON.stringify({ stack: ['Rust'] }),
      },
      { cv: null },
    );
    expect(res.status).toBe(400);
    const { error } = await body(res);
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(Object.keys(error.fields).sort()).toEqual(
      [
        'answers.stack',
        'answers.years',
        'consent',
        'cv',
        'email',
        'fullName',
        'linkedinUrl',
        'phone',
        'portfolioUrl',
      ].sort(),
    );
    expect(error.details.length).toBeGreaterThanOrEqual(9);
  });

  it('no consent → 400 at consent', async () => {
    const { consent: _, ...rest } = base('qa-apply-open');
    void _;
    expect((await body(await apply(rest))).error.fields).toEqual({ consent: expect.any(String) });
  });

  it('ftp: links are refused', async () => {
    const res = await apply({ ...base('qa-apply-open'), portfolioUrl: 'ftp://example.com/me' });
    expect((await body(res)).error.fields).toEqual({ portfolioUrl: expect.any(String) });
  });

  it('answers: wrong option, not a number, unreadable JSON', async () => {
    const pick = await apply({
      ...base('qa-apply-quiz'),
      answers: JSON.stringify({ years: 1, stack: ['TV'] }),
    });
    expect((await body(pick)).error.fields).toEqual({ 'answers.stack': 'Pick from the options' });
    const num = await apply({ ...base('qa-apply-quiz'), answers: JSON.stringify({ years: 'many' }) });
    expect((await body(num)).error.fields).toEqual({ 'answers.years': 'Enter a number' });
    const bad = await apply({ ...base(null), answers: '{nope' });
    expect((await body(bad)).error.fields).toEqual({ answers: expect.any(String) });
  });

  it('too long, one by one', async () => {
    const tooLong = {
      fullName: 'a'.repeat(256),
      email: `${'a'.repeat(250)}@example.test`,
      phone: '1'.repeat(31),
      location: 'a'.repeat(256),
      linkedinUrl: `https://example.com/${'a'.repeat(481)}`,
      portfolioUrl: `https://example.com/${'a'.repeat(481)}`,
      coverLetter: 'a'.repeat(5001),
    };
    const res = await apply({ ...base('qa-apply-open'), ...tooLong });
    expect(res.status).toBe(400);
    expect(Object.keys((await body(res)).error.fields).sort()).toEqual(Object.keys(tooLong).sort());
  });

  it('SQL in any field is only text: kept as typed, or refused, and nothing in the DB moves', async () => {
    const before = await db.select({ n: sql<number>`count(*)::int` }).from(sites);
    const bad = "Robert'); DROP TABLE career_applications; --";
    const { data } = await expectStatus(
      await apply({
        ...base('qa-apply-open'),
        fullName: bad,
        location: "' OR '1'='1",
        linkedinUrl: "https://example.com/?id=1'%20OR%201=1--",
        coverLetter: "'; UPDATE users SET role = 'SUPER_ADMIN'; --\n$1 ${bad} \\x27",
      }),
      201,
    );
    expect(await rowOf(data.id)).toMatchObject({
      fullName: bad,
      location: "' OR '1'='1",
      linkedinUrl: "https://example.com/?id=1'%20OR%201=1--",
      coverLetter: "'; UPDATE users SET role = 'SUPER_ADMIN'; --\n$1 ${bad} \\x27",
    });
    for (const job of ["' OR '1'='1", "qa-apply-open' --", "x'; DROP TABLE sites; --", 'qa-apply-open\0'])
      expect((await body(await apply(base(job)))).error.code, job).toBe('JOB_CLOSED');
    const fields = { email: "a'--", phone: "1' OR 1=1" };
    const refused = await apply({ ...base('qa-apply-open'), ...fields });
    expect(Object.keys((await body(refused)).error.fields).sort()).toEqual(['email', 'phone']);
    const answer = await apply({
      ...base('qa-apply-quiz'),
      answers: JSON.stringify({ years: '1; DROP TABLE sites', stack: ["Go' OR '1'='1"] }),
    });
    expect(Object.keys((await body(answer)).error.fields).sort()).toEqual(['answers.stack', 'answers.years']);
    expect(await db.select({ n: sql<number>`count(*)::int` }).from(sites)).toEqual(before);
  });

  it('a NUL or another hidden character is 400 on that field, never a 500', async () => {
    const odd = {
      fullName: 'Qa\0 Applicant',
      location: 'Dha\u0007ka',
      linkedinUrl: 'https://example.com/\0',
      coverLetter: 'Hello\0',
    };
    const res = await apply({ ...base('qa-apply-open'), ...odd });
    expect(res.status).toBe(400);
    expect(Object.keys((await body(res)).error.fields).sort()).toEqual(Object.keys(odd).sort());
    const lines = await apply({ ...base('qa-apply-open'), fullName: 'Qa\r\nBcc: x@example.test' });
    expect((await body(lines)).error.fields).toEqual({ fullName: 'Use one line' });
  });

  it('the honeypot: looks like a 201, keeps nothing', async () => {
    const email = nextEmail();
    const before = storage.files.size;
    const res = await apply({ ...base('qa-apply-open', email), website: 'http://spam.example' });
    const { data } = await expectStatus(res, 201);
    expect(data.reference).toMatch(/^EXP-/);
    const rows = await db.select().from(careerApplications).where(eq(careerApplications.emailKey, email));
    expect(rows).toEqual([]);
    expect(storage.files.size).toBe(before);
  });

  it('not multipart → 400', async () => {
    const res = await app.request('/api/v1/public/careers/applications', {
      method: 'POST',
      headers: { 'x-site-key': KEY_MAIN, 'content-type': 'application/json', 'x-forwarded-for': nextIp() },
      body: JSON.stringify(base('qa-apply-open')),
    });
    expect(res.status).toBe(400);
  });
});

describe('file checks', () => {
  it('reads zip entry names from the central directory', () => {
    expect(zipEntryNames(DOCX)).toEqual(['[Content_Types].xml', '_rels/.rels', 'word/document.xml']);
    expect(zipEntryNames(Buffer.from('PK\x03\x04 broken'))).toBeNull();
    expect(checkCv(Buffer.from('PK\x03\x04 broken'))).toMatchObject({ ok: false });
  });

  it('cleans the file name', () => {
    expect(cleanCvName('C:\\Users\\me\\Résumé (final).PDF', 'pdf')).toBe('Résumé (final).pdf');
    expect(cleanCvName('<script>.docx', 'docx')).toBe('script.docx');
    expect(cleanCvName('', 'doc')).toBe('cv.doc');
  });

  it('the disk store keeps files under its folder and refuses odd keys', async () => {
    const { mkdtemp, rm } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dir = await mkdtemp(join(tmpdir(), 'qa-cv-'));
    const disk = diskStorage(dir);
    const key = 'cv/00000000-0000-4000-8000-000000000000.pdf';
    await disk.put(key, PDF);
    expect((await disk.get(key))?.equals(PDF)).toBe(true);
    await disk.remove(key);
    expect(await disk.exists(key)).toBe(false);
    expect(await disk.get(key)).toBeNull();
    await expect(disk.put('cv/../../etc/passwd', PDF)).rejects.toThrow(/Bad CV key/);
    await rm(dir, { recursive: true, force: true });
  });
});

describe('the ClamAV client (INSTREAM)', () => {
  /** A fake clamd: reads the INSTREAM chunks, answers what the test says */
  function fakeClamd(answer: (file: Buffer) => string) {
    return new Promise<{ server: Server; port: number }>((resolve) => {
      const server = createServer((socket) => {
        let buf = Buffer.alloc(0);
        socket.on('data', (d) => {
          buf = Buffer.concat([buf, d]);
          const head = Buffer.from('zINSTREAM\0');
          if (buf.length < head.length) return;
          expect(buf.subarray(0, head.length).equals(head)).toBe(true);
          let at = head.length;
          const parts: Buffer[] = [];
          while (at + 4 <= buf.length) {
            const len = buf.readUInt32BE(at);
            if (len === 0) {
              socket.end(`${answer(Buffer.concat(parts))}\0`);
              return;
            }
            if (at + 4 + len > buf.length) return;
            parts.push(buf.subarray(at + 4, at + 4 + len));
            at += 4 + len;
          }
        });
      });
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        resolve({ server, port: typeof addr === 'object' && addr ? addr.port : 0 });
      });
    });
  }

  it('sends the file in chunks and reads OK / FOUND', async () => {
    const seen: number[] = [];
    const { server, port } = await fakeClamd((file) => {
      seen.push(file.length);
      return file.includes('EICAR') ? 'stream: Eicar-Test-Signature FOUND' : 'stream: OK';
    });
    const scanner = clamav('127.0.0.1', port, 5000);
    const big = Buffer.alloc(200_000, 1);
    expect(await scanner.scan(big)).toEqual({ clean: true });
    expect(await scanner.scan(Buffer.from('X5O!P%@AP EICAR'))).toEqual({
      clean: false,
      virus: 'Eicar-Test-Signature',
    });
    expect(seen).toEqual([200_000, 15]);
    server.close();
  });

  it('an odd answer or no clamd → ScanUnavailableError (fails closed)', async () => {
    const { server, port } = await fakeClamd(() => 'INSTREAM size limit exceeded. ERROR');
    await expect(clamav('127.0.0.1', port, 5000).scan(PDF)).rejects.toBeInstanceOf(ScanUnavailableError);
    server.close();
    await expect(clamav('127.0.0.1', port, 2000).scan(PDF)).rejects.toBeInstanceOf(ScanUnavailableError);
  });
});
