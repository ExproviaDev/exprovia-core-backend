import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { and, eq, gt } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../src/config/db';
import { careerConsentVersions, sites } from '../src/db/schema';
import { KEY_MAIN, KEY_P1, adminReq, loginAs, publicGet } from './helpers';

/*
 * The website's contract for the careers numbers and the application form, strict: exactly these
 * fields. Then the dashboard side: roles, saving, the field rules, consent.
 */
const FIELD_NAMES = [
  'fullName',
  'email',
  'phone',
  'location',
  'linkedinUrl',
  'portfolioUrl',
  'coverLetter',
] as const;
const formSchema = z
  .object({
    fields: z
      .array(
        z
          .object({
            name: z.enum(FIELD_NAMES),
            label: z.string().min(1),
            placeholder: z.string(),
            required: z.boolean(),
            enabled: z.boolean(),
            maxLength: z.number().int().positive(),
          })
          .strict(),
      )
      .length(7),
    questions: z.array(
      z
        .object({
          id: z.string(),
          label: z.string(),
          type: z.string(),
          required: z.boolean(),
          options: z.array(z.string()).optional(),
          maxLength: z.number().int().optional(),
        })
        .strict(),
    ),
    cv: z
      .object({
        label: z.string(),
        required: z.literal(true),
        maxBytes: z.literal(5 * 1024 * 1024),
        types: z.tuple([z.literal('pdf'), z.literal('doc'), z.literal('docx')]),
        hint: z.string(),
      })
      .strict(),
    consent: z
      .object({ text: z.string().min(1), version: z.number().int().positive() })
      .strict()
      .nullable(),
    openApplications: z.boolean(),
    success: z.object({ title: z.string(), text: z.string() }).strict(),
  })
  .strict();

let hr: string;
let mainId: string;
const formUrl = () => `/careers/form/${mainId}`;
const json = async (res: Response) => ({ status: res.status, body: await res.json() });

beforeAll(async () => {
  hr = await loginAs('hr@exprovia.test');
  const rows = await db.select({ id: sites.id, slug: sites.slug }).from(sites);
  mainId = rows.find((s) => s.slug === 'exprovia-main')!.id;
});

afterAll(async () => {
  await db
    .delete(careerConsentVersions)
    .where(and(eq(careerConsentVersions.siteId, mainId), gt(careerConsentVersions.version, 1)));
});

describe('careers: the website', () => {
  it('GET /careers/stats counts the open jobs of this website', async () => {
    const { status, body } = await json(await publicGet('/careers/stats', KEY_MAIN));
    expect(status).toBe(200);
    const jobs = (await (await publicGet('/careers/jobs?limit=100', KEY_MAIN)).json()).data;
    expect(jobs.total).toBeGreaterThan(0);
    expect(body.data).toEqual({
      openJobs: jobs.total,
      hiringTeams: new Set(jobs.items.map((j: { department: string }) => j.department)).size,
      remoteJobs: jobs.items.filter((j: { workplace: string }) => j.workplace === 'Remote').length,
    });
  });

  it('a website with no careers: zeros, and no form', async () => {
    const { body } = await json(await publicGet('/careers/stats', KEY_P1));
    expect(body.data).toEqual({ openJobs: 0, hiringTeams: 0, remoteJobs: 0 });
    expect((await publicGet('/careers/application-form', KEY_P1)).status).toBe(404);
  });

  it('GET /careers/application-form has exactly the spec shape; the CV rules come from code', async () => {
    const { status, body } = await json(await publicGet('/careers/application-form', KEY_MAIN));
    expect(status).toBe(200);
    const form = formSchema.parse(body.data);
    expect(form.fields.map((f) => f.name)).toEqual([...FIELD_NAMES]);
    expect(
      form.fields.filter((f) => f.name === 'fullName' || f.name === 'email').every((f) => f.required),
    ).toBe(true);
    expect(form.consent?.version).toBe(1);
    expect(form.questions[0]).toMatchObject({ id: 'how-heard', type: 'select' });
  });
});

describe('application form: roles', () => {
  it('HR and super admin edit it; a writer and a lead manager may not', async () => {
    const admin = await loginAs('admin@exprovia.test');
    expect((await adminReq(hr, 'GET', formUrl())).status).toBe(200);
    expect((await adminReq(admin, 'GET', formUrl())).status).toBe(200);
    for (const who of ['writer@exprovia.test', 'leads@exprovia.test']) {
      const cookie = await loginAs(who);
      expect((await adminReq(cookie, 'GET', formUrl())).status).toBe(403);
      expect((await adminReq(cookie, 'PATCH', formUrl(), { cvLabel: 'x' })).status).toBe(403);
    }
  });

  it('an unknown website is 404', async () => {
    const missing = '00000000-0000-4000-8000-000000000000';
    expect((await adminReq(hr, 'GET', `/careers/form/${missing}`)).status).toBe(404);
    expect((await adminReq(hr, 'PATCH', `/careers/form/${missing}`, { cvLabel: 'x' })).status).toBe(404);
  });
});

describe('application form: saving', () => {
  const fieldsOf = async () => (await (await adminReq(hr, 'GET', formUrl())).json()).data.fields;

  it('full name and email stay on and required; limits stay under the API maximum', async () => {
    const fields = await fieldsOf();
    let res = await json(
      await adminReq(hr, 'PUT', `${formUrl()}/fields`, {
        items: fields.map((f: { name: string }) => (f.name === 'email' ? { ...f, enabled: false } : f)),
      }),
    );
    expect(res.body.error.details[0].path).toBe('items.1.required');
    res = await json(
      await adminReq(hr, 'PUT', `${formUrl()}/fields`, {
        items: fields.map((f: { name: string }) =>
          f.name === 'coverLetter' ? { ...f, maxLength: 9000 } : f,
        ),
      }),
    );
    expect(res.body.error.details[0].path).toBe('items.6.maxLength');
    res = await json(
      await adminReq(hr, 'PUT', `${formUrl()}/fields`, {
        items: fields.map((f: { name: string }) =>
          f.name === 'phone' ? { ...f, required: true, enabled: false } : f,
        ),
      }),
    );
    expect(res.body.error.details[0].path).toBe('items.2.enabled');
    res = await json(await adminReq(hr, 'PUT', `${formUrl()}/fields`, { items: fields.slice(0, 6) }));
    expect(res.body.error.details[0].message).toMatch(/Missing: coverLetter/);
  });

  it('a new order and a turned-off field show on the website', async () => {
    const fields = await fieldsOf();
    const changed = [...fields.slice(1), { ...fields[0] }].map((f: { name: string }) =>
      f.name === 'phone' ? { ...f, enabled: false } : f,
    );
    expect((await adminReq(hr, 'PUT', `${formUrl()}/fields`, { items: changed })).status).toBe(200);
    const form = (await (await publicGet('/careers/application-form', KEY_MAIN)).json()).data;
    expect(form.fields.at(-1).name).toBe('fullName');
    expect(form.fields.find((f: { name: string }) => f.name === 'phone').enabled).toBe(false);
    await adminReq(hr, 'PUT', `${formUrl()}/fields`, { items: fields });
  });

  it('the form questions are saved like a job’s and reach the website', async () => {
    const saved = (await (await adminReq(hr, 'GET', formUrl())).json()).data.questions;
    const res = await adminReq(hr, 'PUT', `${formUrl()}/questions`, {
      items: [{ key: 'visa', label: 'Do you need a visa?', type: 'yesno', required: true }],
    });
    expect(res.status).toBe(200);
    const form = (await (await publicGet('/careers/application-form', KEY_MAIN)).json()).data;
    expect(form.questions).toEqual([
      { id: 'visa', label: 'Do you need a visa?', type: 'yesno', required: true },
    ]);
    await adminReq(hr, 'PUT', `${formUrl()}/questions`, { items: saved });
  });

  it('a consent change is a new version; the same text is refused; old versions stay', async () => {
    const now = (await (await adminReq(hr, 'GET', formUrl())).json()).data.consent;
    let res = await json(await adminReq(hr, 'POST', `${formUrl()}/consent`, { text: now.text }));
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe('text');
    res = await json(
      await adminReq(hr, 'POST', `${formUrl()}/consent`, { text: 'QA consent text, version two.' }),
    );
    expect(res.status).toBe(201);
    expect(res.body.data.version).toBe(now.version + 1);
    const form = (await (await publicGet('/careers/application-form', KEY_MAIN)).json()).data;
    expect(form.consent).toEqual({ text: 'QA consent text, version two.', version: now.version + 1 });
    const history = (await (await adminReq(hr, 'GET', `${formUrl()}/consent`)).json()).data;
    expect(history.map((h: { version: number }) => h.version)).toEqual([now.version + 1, now.version]);
    expect(history[1].text).toBe(now.text);
  });

  it('the CV label and thank-you texts save; the CV rules cannot be sent', async () => {
    let res = await json(await adminReq(hr, 'PATCH', formUrl(), { maxBytes: 50_000_000 }));
    expect(res.status).toBe(400);
    const before = (await (await adminReq(hr, 'GET', formUrl())).json()).data.successTitle;
    res = await json(await adminReq(hr, 'PATCH', formUrl(), { successTitle: 'QA thanks' }));
    expect(res.status).toBe(200);
    expect((await (await publicGet('/careers/application-form', KEY_MAIN)).json()).data.success.title).toBe(
      'QA thanks',
    );
    await adminReq(hr, 'PATCH', formUrl(), { successTitle: before });
  });

  it('the hiring email is checked and never reaches the website; open applications does', async () => {
    const before = (await (await adminReq(hr, 'GET', formUrl())).json()).data;
    let res = await json(await adminReq(hr, 'PATCH', formUrl(), { hiringEmail: 'nope' }));
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe('hiringEmail');
    res = await json(
      await adminReq(hr, 'PATCH', formUrl(), { hiringEmail: 'Jobs@example.test', openApplications: false }),
    );
    expect(res.body.data).toMatchObject({ hiringEmail: 'jobs@example.test', openApplications: false });
    const text = await (await publicGet('/careers/application-form', KEY_MAIN)).text();
    expect(text).not.toContain('jobs@example.test');
    expect(JSON.parse(text).data.openApplications).toBe(false);
    res = await json(await adminReq(hr, 'PATCH', formUrl(), { hiringEmail: '' }));
    expect(res.body.data.hiringEmail).toBeNull();
    const { hiringEmail, openApplications } = before;
    await adminReq(hr, 'PATCH', formUrl(), { hiringEmail, openApplications });
  });
});
