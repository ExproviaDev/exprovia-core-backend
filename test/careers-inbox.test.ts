import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { eq, inArray, like, sql } from 'drizzle-orm';

type Mail = { to: string[]; subject: string; html: string; replyTo?: string };
const mail = vi.hoisted(() => ({ sent: [] as Mail[], fail: null as string | null }));
vi.mock('../src/config/resend', () => ({
  resend: {
    emails: {
      send: async (m: Mail) => {
        if (mail.fail) return { data: null, error: { message: mail.fail } };
        mail.sent.push(m);
        return { data: { id: 're_test' }, error: null };
      },
    },
  },
}));

import { db } from '../src/config/db';
import {
  careerApplicationAnswers,
  careerApplicationEmails,
  careerApplicationEvents,
  careerApplicationNotes,
  careerApplications,
  careerDepartments,
  careerEmailTemplates,
  careerJobs,
  careerFormSettings,
  sites,
  users,
} from '../src/db/schema';
import { closeExpired, sweepOrphanCvs } from '../src/services/careerMaintenance.service';
import { diskStorage, memoryStorage, setCvStorage } from '../src/services/cvStorage.service';
import { adminReq, loginAs } from './helpers';

/* The applications inbox (/admin/careers/applications), its templates, and the jobs that run by themselves */

const storage = memoryStorage();
const A = '/careers/applications';
let hr = '';
let admin = '';
let mainId = '';
let p1Id = '';
let jobId = '';
let otherJobId = '';
let hiringEmail: string | null = null;
const ids: Record<'mina' | 'rafi' | 'open', string> = { mina: '', rafi: '', open: '' };

const ok = async (p: Response | Promise<Response>, status = 200) => {
  const res = await p;
  expect(res.status, await res.clone().text()).toBe(status);
  return res.json();
};
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);
let seq = 0;

async function addApplication(v: Partial<typeof careerApplications.$inferInsert> = {}) {
  const key = `cv/${randomUUID()}.pdf`;
  const n = ++seq;
  const [row] = await db
    .insert(careerApplications)
    .values({
      reference: `QA-${String(n).padStart(5, '0')}`,
      siteId: mainId,
      kind: 'job',
      jobId,
      jobTitleAtApply: 'QA Inbox Engineer',
      jobSlugAtApply: 'qa-inbox-job',
      fullName: `Qa Person ${n}`,
      email: `qa-inbox-${n}@example.test`,
      emailKey: `qa-inbox-${n}@example.test`,
      cvStorageKey: key,
      cvOriginalName: 'My CV.pdf',
      cvMime: 'application/pdf',
      cvSize: 9,
      cvSha256: 'x'.repeat(64),
      ipAddress: '203.0.113.7',
      ...v,
    })
    .returning();
  await storage.put(row!.cvStorageKey, Buffer.from('%PDF-1.7\n'));
  return row!;
}
const exists = async (id: string) =>
  (await db.select().from(careerApplications).where(eq(careerApplications.id, id))).length > 0;
const one = async (id: string) => (await ok(adminReq(hr, 'GET', `${A}/${id}`))).data;
const list = async (query: string) => await ok(adminReq(hr, 'GET', `${A}?${query}`));
const found = async (query: string) =>
  (await list(`q=qa-inbox&${query}`)).data.map((x: { id: string }) => x.id).sort();

beforeAll(async () => {
  setCvStorage(storage);
  hr = await loginAs('hr@exprovia.test');
  admin = await loginAs('admin@exprovia.test');
  const all = await db.select().from(sites);
  mainId = all.find((s) => s.slug === 'exprovia-main')!.id;
  p1Id = all.find((s) => s.slug === 'portfolio-1')!.id;
  const [page] = await db.select().from(careerFormSettings).where(eq(careerFormSettings.siteId, mainId));
  hiringEmail = page!.hiringEmail;
  await db
    .update(careerFormSettings)
    .set({ hiringEmail: 'hiring@example.test' })
    .where(eq(careerFormSettings.siteId, mainId));
  const [d] = await db
    .insert(careerDepartments)
    .values({ slug: 'qa-inbox-dept', label: 'QA Inbox' })
    .returning();
  const [j1, j2] = await db
    .insert(careerJobs)
    .values([
      { slug: 'qa-inbox-job', title: 'QA Inbox Engineer', departmentId: d!.id, status: 'published' },
      { slug: 'qa-inbox-other', title: 'QA Inbox Designer', departmentId: d!.id, status: 'closed' },
    ])
    .returning();
  jobId = j1!.id;
  otherJobId = j2!.id;
  ids.mina = (
    await addApplication({
      fullName: 'Mina <b>Rahman</b>',
      coverLetter: '=HYPERLINK("http://evil.example")',
      phone: '+880 1700 000000',
      createdAt: daysAgo(2),
    })
  ).id;
  ids.rafi = (
    await addApplication({
      jobId: otherJobId,
      jobTitleAtApply: 'QA Inbox Designer',
      jobSlugAtApply: 'qa-inbox-other',
      status: 'interview',
      createdAt: daysAgo(1),
    })
  ).id;
  ids.open = (
    await addApplication({
      siteId: p1Id,
      kind: 'open',
      jobId: null,
      jobTitleAtApply: null,
      jobSlugAtApply: null,
    })
  ).id;
  await db.insert(careerApplicationAnswers).values([
    {
      applicationId: ids.mina,
      position: 0,
      questionKey: 'years',
      questionLabel: 'Years',
      questionType: 'number',
      value: '7',
    },
    {
      applicationId: ids.mina,
      position: 1,
      questionKey: 'stack',
      questionLabel: 'Stack',
      questionType: 'checkbox',
      value: 'Node',
    },
    {
      applicationId: ids.mina,
      position: 1,
      questionKey: 'stack',
      questionLabel: 'Stack',
      questionType: 'checkbox',
      value: 'Go',
    },
  ]);
});

beforeEach(() => {
  mail.sent.length = 0;
  mail.fail = null;
});

afterAll(async () => {
  await db.delete(careerApplications).where(like(careerApplications.emailKey, 'qa-inbox-%'));
  await db.delete(careerJobs).where(like(careerJobs.slug, 'qa-inbox-%'));
  await db.delete(careerDepartments).where(eq(careerDepartments.slug, 'qa-inbox-dept'));
  await db.delete(careerEmailTemplates);
  await db.update(careerFormSettings).set({ hiringEmail }).where(eq(careerFormSettings.siteId, mainId));
  setCvStorage(undefined);
});

describe('roles', () => {
  it('HR and super admin only, on every route', async () => {
    const writer = await loginAs('writer@exprovia.test');
    const leads = await loginAs('leads@exprovia.test');
    const paths = [
      A,
      `${A}/jobs`,
      `${A}/export.csv`,
      `${A}/export.xlsx`,
      `${A}/${ids.mina}`,
      `${A}/${ids.mina}/email-draft`,
      '/careers/reviewers',
      '/careers/email-templates',
    ];
    for (const path of paths) {
      expect((await adminReq(hr, 'GET', path)).status, path).toBe(200);
      expect((await adminReq(admin, 'GET', path)).status, path).toBe(200);
      expect((await adminReq(writer, 'GET', path)).status, path).toBe(403);
      expect((await adminReq(leads, 'GET', path)).status, path).toBe(403);
      expect((await adminReq('', 'GET', path)).status, path).toBe(401);
    }
    expect((await adminReq(writer, 'GET', `${A}/${ids.mina}/cv`)).status).toBe(403);
    expect((await adminReq(writer, 'DELETE', `${A}/${ids.mina}`)).status).toBe(403);
    expect(
      (await adminReq(leads, 'POST', `${A}/${ids.mina}/email`, { subject: 'x', body: 'x' })).status,
    ).toBe(403);
  });

  it('reviewers: active HR users and super admins, only id and name', async () => {
    const { data } = await ok(adminReq(hr, 'GET', '/careers/reviewers'));
    const staff = await db
      .select()
      .from(users)
      .where(inArray(users.role, ['HR', 'SUPER_ADMIN']));
    expect(data.map((u: { id: string }) => u.id).sort()).toEqual(
      staff
        .filter((u) => u.isActive)
        .map((u) => u.id)
        .sort(),
    );
    expect(Object.keys(data[0]).sort()).toEqual(['id', 'name']);
  });
});

describe('the list', () => {
  it('newest first, with the job, the website and no private fields', async () => {
    const { data, meta } = await list('q=qa-inbox');
    expect(data.map((x: { id: string }) => x.id)).toEqual([ids.open, ids.rafi, ids.mina]);
    expect(meta).toMatchObject({ total: 3, nextCursor: null });
    expect(data[2]).toMatchObject({
      jobTitle: 'QA Inbox Engineer',
      kind: 'job',
      status: 'new',
      rating: null,
    });
    expect(data[0]).toMatchObject({ jobTitle: null, kind: 'open', siteId: p1Id });
    expect(JSON.stringify(data)).not.toMatch(/cvStorageKey|203\.0\.113/);
  });

  it('each filter', async () => {
    const { mina, rafi, open } = ids;
    expect(await found(`jobId=${jobId}`)).toEqual([mina]);
    expect(await found('kind=open')).toEqual([open]);
    expect(await found('status=interview')).toEqual([rafi]);
    expect(await found(`siteId=${mainId}`)).toEqual([mina, rafi].sort());
    expect(await found('assignedTo=none')).toEqual([mina, rafi, open].sort());
    expect(await found(`from=${daysAgo(1.5).toISOString()}&to=${daysAgo(0.5).toISOString()}`)).toEqual([
      rafi,
    ]);
    expect((await list('q=QA-00001')).data.map((x: { id: string }) => x.id)).toEqual([mina]);
    // a % is a letter here, not "anything"
    expect((await list('q=%25%25')).data).toEqual([]);
  });

  it('a wrong filter → 400 on that field', async () => {
    for (const [query, path] of [
      ['status=sleeping', 'status'],
      ['assignedTo=me', 'assignedTo'],
      ['limit=101', 'limit'],
      ['from=2027-02-02&to=2027-01-01', 'from'],
      ['cursor=nope', 'cursor'],
    ]) {
      const { error } = await ok(adminReq(hr, 'GET', `${A}?${query}`), 400);
      expect(error.details[0].path).toBe(path);
    }
  });

  it('pages by cursor without a gap or a repeat', async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page: { data: { id: string }[]; meta: { nextCursor: string | null } } = await list(
        `q=qa-inbox&limit=1${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
      );
      seen.push(...page.data.map((x) => x.id));
      cursor = page.meta.nextCursor;
    } while (cursor);
    expect(seen).toEqual([ids.open, ids.rafi, ids.mina]);
  });

  it('the job filter lists only jobs someone applied to', async () => {
    const { data } = await ok(adminReq(hr, 'GET', `${A}/jobs`));
    expect(data).toContainEqual({ jobId, title: 'QA Inbox Engineer', count: 1 });
    expect(data.find((x: { jobId: string | null }) => x.jobId === null).count).toBeGreaterThanOrEqual(1);
  });
});

describe('export', () => {
  it('CSV: the same filters, answers in one cell, and a formula stays text', async () => {
    const res = await adminReq(hr, 'GET', `${A}/export.csv?q=qa-inbox&jobId=${jobId}`);
    expect(res.headers.get('content-disposition')).toMatch(/applications-\d{4}-\d\d-\d\d\.csv/);
    const csv = await res.text();
    expect(csv).toContain(`"'=HYPERLINK(""http://evil.example"")"`);
    expect(csv).toContain(`"'+880 1700 000000"`);
    expect(csv).toContain('"Years: 7\nStack: Node, Go"');
    expect(csv).not.toContain('QA Inbox Designer');
  });

  it('XLSX is a real Excel file', async () => {
    const res = await adminReq(hr, 'GET', `${A}/export.xlsx?q=qa-inbox`);
    expect(
      Buffer.from(await res.arrayBuffer())
        .subarray(0, 2)
        .toString(),
    ).toBe('PK');
  });
});

describe('one application', () => {
  it('its fields, answers grouped by question, and no private fields', async () => {
    const a = await one(ids.mina);
    expect(a).toMatchObject({ fullName: 'Mina <b>Rahman</b>', cv: { name: 'My CV.pdf', size: 9 } });
    expect(a.answers).toEqual([
      { key: 'years', label: 'Years', type: 'number', values: ['7'] },
      { key: 'stack', label: 'Stack', type: 'checkbox', values: ['Node', 'Go'] },
    ]);
    expect(JSON.stringify(a)).not.toMatch(/storageKey|sha256|203\.0\.113|emailKey/i);
  });

  it('an unknown id → 404', async () => {
    await ok(adminReq(hr, 'GET', `${A}/${randomUUID()}`), 404);
    await ok(adminReq(hr, 'PATCH', `${A}/${randomUUID()}`, { status: 'offer' }), 404);
    await ok(adminReq(hr, 'GET', `${A}/nope`), 400);
  });

  it('status, rating and reviewer: one history line per real change, with who did it', async () => {
    const { id } = await addApplication();
    const [me] = await db.select().from(users).where(eq(users.email, 'hr@exprovia.test'));
    const patch = (body: unknown) => ok(adminReq(hr, 'PATCH', `${A}/${id}`, body));
    await patch({ status: 'reviewing', rating: 4, assignedTo: me!.id });
    await patch({ status: 'reviewing', rating: 4 }); // nothing new
    const { data } = await patch({ rating: null, assignedTo: null });
    expect(data).toMatchObject({ status: 'reviewing', rating: null, assignedTo: null });
    const lines = data.events.map((e: Record<string, unknown>) => [e.kind, e.toStatus ?? e.detail, e.actor]);
    expect(lines).toHaveLength(5);
    expect(lines).toEqual(
      expect.arrayContaining([
        ['status', 'reviewing', me!.name],
        ['rating', '4 of 5', me!.name],
        ['assigned', me!.name, me!.name],
        ['rating', 'Rating removed', me!.name],
        ['assigned', 'Nobody', me!.name],
      ]),
    );
    // a status change never sends an email
    expect(mail.sent).toEqual([]);
  });

  it('two changes at once: the history is still a chain', async () => {
    const { id } = await addApplication();
    await Promise.all(
      ['reviewing', 'interview', 'offer'].map((status) =>
        ok(adminReq(hr, 'PATCH', `${A}/${id}`, { status })),
      ),
    );
    const rows = await db
      .select()
      .from(careerApplicationEvents)
      .where(eq(careerApplicationEvents.applicationId, id));
    const next = new Map(rows.map((e) => [e.fromStatus, e.toStatus]));
    let at: string | null | undefined = 'new';
    for (let i = 0; i < 3; i++) at = next.get(at as 'new');
    expect(at).toBe((await one(id)).status);
  });

  it('wrong values → 400; a reviewer must be HR or a super admin', async () => {
    const [writer] = await db.select().from(users).where(eq(users.email, 'writer@exprovia.test'));
    for (const [body, path] of [
      [{ rating: 6 }, 'rating'],
      [{ status: 'sleeping' }, 'status'],
      [{ assignedTo: writer!.id }, 'assignedTo'],
      [{ status: 'offer', assignedTo: randomUUID() }, 'assignedTo'],
      [{}, ''],
    ] as const) {
      const { error } = await ok(adminReq(hr, 'PATCH', `${A}/${ids.rafi}`, body), 400);
      expect(error.details[0].path).toBe(path);
    }
    expect((await one(ids.rafi)).status).toBe('interview'); // nothing half saved
  });

  it('notes, with their author, newest first', async () => {
    const { id } = await addApplication();
    await ok(adminReq(hr, 'POST', `${A}/${id}/notes`, { body: 'First call went well' }), 201);
    const { data } = await ok(adminReq(admin, 'POST', `${A}/${id}/notes`, { body: 'Agreed' }), 201);
    expect(data.notes.map((n: { body: string }) => n.body)).toEqual(['Agreed', 'First call went well']);
    expect(data.notes[0].author).toBeTruthy();
    await ok(adminReq(hr, 'POST', `${A}/${id}/notes`, { body: '   ' }), 400);
  });
});

describe('the CV', () => {
  it('downloads as an attachment, never cached, and is written in the history', async () => {
    const { id, reference } = await addApplication({ cvOriginalName: 'মিনা "CV".pdf' });
    const res = await adminReq(hr, 'GET', `${A}/${id}/cv`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('%PDF-1.7\n');
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const cd = res.headers.get('content-disposition')!;
    expect(cd).toMatch(/^attachment; filename="[\x20-\x7e]+"; filename\*=UTF-8''/);
    expect(decodeURIComponent(cd.split("UTF-8''")[1]!)).toBe(`${reference} মিনা "CV".pdf`);
    expect((await one(id)).events[0].kind).toBe('cv_downloaded');
  });

  it('a file that is gone → 404 CV_MISSING; no storage → 503', async () => {
    const app = await addApplication();
    storage.files.delete(app.cvStorageKey);
    const { error } = await ok(adminReq(hr, 'GET', `${A}/${app.id}/cv`), 404);
    expect(error.code).toBe('CV_MISSING');
    setCvStorage(null);
    await ok(adminReq(hr, 'GET', `${A}/${app.id}/cv`), 503).finally(() => setCvStorage(storage));
  });
});

describe('emails', () => {
  it('the draft has the applicant in it; the status picks the template', async () => {
    const { data } = await ok(adminReq(hr, 'GET', `${A}/${ids.mina}/email-draft?status=interview`));
    expect(data).toMatchObject({ template: 'interview', replyTo: 'hiring@example.test' });
    expect(data.subject).toBe('Interview for the QA Inbox Engineer role (QA-00001)');
    expect(data.body).toContain('Hi Mina,');
    for (const status of ['new', 'reviewing', 'offer', 'hired', 'rejected', 'withdrawn']) {
      const d = (await ok(adminReq(hr, 'GET', `${A}/${ids.open}/email-draft?status=${status}`))).data;
      expect(d.subject + d.body).not.toMatch(/\{\{|null|undefined/);
    }
  });

  it('sends what HR wrote, escaped, with reply-to, and logs it', async () => {
    const { id, email } = await addApplication();
    const { data } = await ok(
      adminReq(hr, 'POST', `${A}/${id}/email`, {
        subject: 'Hello\nthere',
        body: 'Hi <script>x</script>\nline two\n\nBye',
        template: 'interview',
      }),
      201,
    );
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]).toMatchObject({
      to: [email],
      subject: 'Hello there',
      replyTo: 'hiring@example.test',
      html: '<p>Hi &lt;script&gt;x&lt;/script&gt;<br>line two</p><p>Bye</p>',
    });
    expect(data.emails[0]).toMatchObject({ subject: 'Hello there', template: 'interview', error: null });
    expect(data.events[0]).toMatchObject({ kind: 'email_sent', detail: 'Hello there' });
  });

  it('a {{word}} left in it is refused', async () => {
    const { error } = await ok(
      adminReq(hr, 'POST', `${A}/${ids.mina}/email`, { subject: 'Hi', body: 'Dear {{firstName}}' }),
      400,
    );
    expect(error.details[0].path).toBe('body');
    expect(mail.sent).toEqual([]);
  });

  it('a failure is told and logged, and is not "sent" in the history', async () => {
    const { id } = await addApplication();
    mail.fail = 'domain not verified';
    const { error } = await ok(adminReq(hr, 'POST', `${A}/${id}/email`, { subject: 'Hi', body: 'Hi' }), 502);
    expect(error).toMatchObject({ code: 'EMAIL_FAILED' });
    const a = await one(id);
    expect(a.emails[0].error).toBe('domain not verified');
    expect(a.events).toEqual([]);
  });

  it('templates: seven defaults, HR can change one, an unknown word is refused', async () => {
    const { data } = await ok(adminReq(hr, 'GET', '/careers/email-templates'));
    expect(data).toHaveLength(7);
    expect(data.every((t: { customized: boolean }) => !t.customized)).toBe(true);
    const put = (body: unknown) => adminReq(hr, 'PUT', '/careers/email-templates/offer', body);
    const saved = (await ok(put({ subject: 'Offer {{reference}}', body: 'Dear {{ name }}' }))).data;
    expect(saved).toMatchObject({ customized: true, subject: 'Offer {{reference}}' });
    expect(saved.defaults.subject).not.toBe(saved.subject);
    const draft = (await ok(adminReq(hr, 'GET', `${A}/${ids.rafi}/email-draft?status=offer`))).data;
    expect(draft).toMatchObject({ subject: 'Offer QA-00002', body: 'Dear Qa Person 2' });
    for (const body of ['Hi {{salary}}', 'Hi {{name', 'Hi {{first name}}'])
      expect((await ok(put({ subject: 'x', body }), 400)).error.details[0].path).toBe('body');
    await ok(adminReq(hr, 'PUT', '/careers/email-templates/nope', { subject: 'x', body: 'x' }), 400);
  });
});

describe('delete', () => {
  it('removes the CV and everything about it', async () => {
    const app = await addApplication();
    await ok(adminReq(hr, 'POST', `${A}/${app.id}/notes`, { body: 'note' }), 201);
    await ok(adminReq(hr, 'DELETE', `${A}/${app.id}`));
    expect(storage.files.has(app.cvStorageKey)).toBe(false);
    expect(await exists(app.id)).toBe(false);
    for (const t of [careerApplicationNotes, careerApplicationEvents, careerApplicationEmails])
      expect(await db.select().from(t).where(eq(t.applicationId, app.id))).toEqual([]);
    await ok(adminReq(hr, 'DELETE', `${A}/${app.id}`), 404);
  });

  it('keeps the application when its CV cannot be removed', async () => {
    const app = await addApplication();
    setCvStorage({ ...storage, remove: async () => Promise.reject(new Error('disk')) });
    await ok(adminReq(hr, 'DELETE', `${A}/${app.id}`), 503).finally(() => setCvStorage(storage));
    expect(await exists(app.id)).toBe(true);
  });
});

describe('the jobs that run by themselves', () => {
  it('closeExpired: only published jobs past their closing day, once', async () => {
    const [d] = await db.select().from(careerDepartments).where(eq(careerDepartments.slug, 'qa-inbox-dept'));
    const day = (n: number) => daysAgo(n).toISOString().slice(0, 10);
    const base = { departmentId: d!.id, title: 'QA', postedAt: day(5) };
    await db.insert(careerJobs).values([
      { ...base, slug: 'qa-inbox-past', status: 'published', closesAt: day(1) },
      { ...base, slug: 'qa-inbox-today', status: 'published', closesAt: day(0) },
      { ...base, slug: 'qa-inbox-draft', status: 'draft', closesAt: day(1) },
    ]);
    expect((await closeExpired()).map((j) => j.slug)).toEqual(['qa-inbox-past']);
    expect(await closeExpired()).toEqual([]);
    const [past] = await db.select().from(careerJobs).where(eq(careerJobs.slug, 'qa-inbox-past'));
    expect(past).toMatchObject({ status: 'closed', closedReason: 'expired' });
    expect(past!.closedAt).toBeInstanceOf(Date);
  });

  it('sweepOrphanCvs: only files older than an hour that no application owns', async () => {
    const owned = await addApplication({ createdAt: daysAgo(2000), status: 'rejected' }); // however old
    const orphan = `cv/${randomUUID()}.pdf`;
    const fresh = `cv/${randomUUID()}.pdf`;
    await storage.put(orphan, Buffer.from('x'));
    await storage.put(fresh, Buffer.from('x'));
    storage.written.set(orphan, daysAgo(1));
    storage.written.set(owned.cvStorageKey, daysAgo(1));
    expect(await sweepOrphanCvs()).toBe(1);
    expect([orphan, fresh, owned.cvStorageKey].map((k) => storage.files.has(k))).toEqual([false, true, true]);
    expect(await exists(owned.id)).toBe(true);
  });

  it('the disk store lists its own files, half-written ones too, and nothing else', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'qa-cv-'));
    try {
      const disk = diskStorage(dir);
      expect(await disk.list()).toEqual([]); // no folder yet
      const key = `cv/${randomUUID()}.pdf`;
      const half = `cv/${randomUUID()}.docx.part`;
      await disk.put(key, Buffer.from('x'));
      await writeFile(join(dir, half), 'x');
      await writeFile(join(dir, 'cv', 'notes.txt'), 'x');
      await utimes(join(dir, half), daysAgo(1), daysAgo(1));
      const files = await disk.list();
      expect(files.map((f) => f.key).sort()).toEqual([key, half].sort());
      expect(files.find((f) => f.key === half)!.writtenAt.getTime()).toBeLessThan(Date.now() - 3600_000);
      await disk.remove(half);
      expect((await disk.list()).map((f) => f.key)).toEqual([key]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

it('no applications table has a json column', async () => {
  const rows = await db.execute(sql`
    SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name LIKE 'career%' AND data_type IN ('jsonb', 'json')`);
  expect([...rows]).toEqual([]);
});
