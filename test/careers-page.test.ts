import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { and, eq, gt } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../src/config/db';
import { careerConsentVersions, careerPages, sites } from '../src/db/schema';
import { KEY_MAIN, KEY_P1, adminReq, loginAs, publicGet } from './helpers';

/*
 * The website's contract for /careers (the careers spec, 2.1) and the application form (2.5), strict:
 * exactly these fields. Then the dashboard side: roles, saving, the picture and field rules, consent.
 */
const tone = z.enum(['p', 's', 't']);
const iconCard = z
  .object({ title: z.string().min(1), text: z.string(), icon: z.string().regex(/^Lu/), tone })
  .strict();
const image = z
  .object({
    url: z.string().min(1),
    alt: z.string(),
    width: z.number().int().nullable(),
    height: z.number().int().nullable(),
  })
  .strict();
const block = { kick: z.string(), title: z.string(), text: z.string() };
const pageSchema = z
  .object({
    seo: z.object({ title: z.string(), description: z.string(), indexable: z.boolean() }).strict(),
    hero: z
      .object({
        kickHiring: z.string(),
        kickNone: z.string(),
        title: z.string(),
        titleHighlight: z.string(),
        text: z.string(),
        gallery: z.array(
          z
            .object({
              image,
              chip: z.object({ icon: z.string(), text: z.string() }).strict().nullable(),
            })
            .strict(),
        ),
        statsLink: z.object({ small: z.string(), label: z.string() }).strict(),
      })
      .strict(),
    stats: z
      .object({ openJobs: z.number().int(), hiringTeams: z.number().int(), remoteJobs: z.number().int() })
      .strict(),
    openings: z.object(block).strict(),
    openApplication: z
      .object({
        enabled: z.boolean(),
        title: z.string(),
        text: z.string(),
        buttonLabel: z.string(),
        email: z.string().nullable(),
      })
      .strict(),
    benefits: z.object({ ...block, items: z.array(iconCard) }).strict(),
    why: z
      .object({
        ...block,
        image: image.nullable(),
        caption: z.object({ title: z.string(), text: z.string() }).strict(),
        reasons: z.array(iconCard),
      })
      .strict(),
    values: z.object({ ...block, items: z.array(iconCard) }).strict(),
    process: z
      .object({
        ...block,
        steps: z.array(iconCard.extend({ focus: z.string() }).strict()),
        finish: z.object({ title: z.string(), text: z.string() }).strict(),
      })
      .strict(),
    faq: z
      .object({ ...block, items: z.array(z.object({ question: z.string(), answer: z.string() }).strict()) })
      .strict(),
    jobPage: z
      .object({
        sections: z
          .object({
            about: z.string(),
            responsibilities: z.string(),
            requirements: z.string(),
            niceToHave: z.string(),
            skills: z.string(),
            offer: z.string(),
            overview: z.string(),
            process: z.string(),
            others: z.string(),
          })
          .strict(),
        apply: z
          .object({
            ...block,
            checklist: z.array(z.object({ title: z.string(), text: z.string(), icon: z.string() }).strict()),
            emailNote: z.string(),
          })
          .strict(),
      })
      .strict(),
  })
  .strict();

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
    success: z.object({ title: z.string(), text: z.string() }).strict(),
  })
  .strict();

let hr: string;
let mainId: string;
let p1Id: string;
const pageUrl = () => `/careers/page/${mainId}`;
const formUrl = () => `/careers/form/${mainId}`;
const json = async (res: Response) => ({ status: res.status, body: await res.json() });

beforeAll(async () => {
  hr = await loginAs('hr@exprovia.test');
  const rows = await db.select({ id: sites.id, slug: sites.slug }).from(sites);
  mainId = rows.find((s) => s.slug === 'exprovia-main')!.id;
  p1Id = rows.find((s) => s.slug === 'portfolio-1')!.id;
});

afterAll(async () => {
  await db.delete(careerPages).where(eq(careerPages.siteId, p1Id));
  await db
    .delete(careerConsentVersions)
    .where(and(eq(careerConsentVersions.siteId, mainId), gt(careerConsentVersions.version, 1)));
});

describe('careers page: the website', () => {
  it('GET /careers/page has exactly the spec shape, and stats count the open jobs', async () => {
    const { status, body } = await json(await publicGet('/careers/page', KEY_MAIN));
    expect(status).toBe(200);
    const page = pageSchema.parse(body.data);
    expect(page.hero.gallery).toHaveLength(3);
    expect(page.hero.gallery[2]!.chip).toBeNull();
    expect(page.seo.indexable).toBe(false);
    expect(page.why.image).toEqual({
      url: '/images/careers/why.webp',
      alt: expect.any(String),
      width: 1200,
      height: 1500,
    });
    const jobs = (await (await publicGet('/careers/jobs?limit=100', KEY_MAIN)).json()).data;
    expect(page.stats.openJobs).toBe(jobs.total);
    expect(page.stats.remoteJobs).toBe(
      jobs.items.filter((j: { workplace: string }) => j.workplace === 'Remote').length,
    );
    expect(page.stats.hiringTeams).toBe(
      new Set(jobs.items.map((j: { department: string }) => j.department)).size,
    );
  });

  it('a website with no careers page gets 404 NOT_FOUND, not the main one', async () => {
    const res = await publicGet('/careers/page', KEY_P1);
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe('NOT_FOUND');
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

describe('careers page: roles', () => {
  it('HR and super admin edit it; a writer and a lead manager may not', async () => {
    const admin = await loginAs('admin@exprovia.test');
    const writer = await loginAs('writer@exprovia.test');
    const leads = await loginAs('leads@exprovia.test');
    for (const path of [pageUrl(), formUrl()]) {
      expect((await adminReq(hr, 'GET', path)).status).toBe(200);
      expect((await adminReq(admin, 'GET', path)).status).toBe(200);
      expect((await adminReq(writer, 'GET', path)).status).toBe(403);
      expect((await adminReq(leads, 'GET', path)).status).toBe(403);
    }
    expect((await adminReq(writer, 'PATCH', pageUrl(), { heroTitle: 'x' })).status).toBe(403);
  });

  it('an unknown website is 404', async () => {
    const missing = '00000000-0000-4000-8000-000000000000';
    expect((await adminReq(hr, 'GET', `/careers/page/${missing}`)).status).toBe(404);
    expect((await adminReq(hr, 'PATCH', `/careers/form/${missing}`, { cvLabel: 'x' })).status).toBe(404);
  });
});

describe('careers page: saving', () => {
  it('a change shows on the website at once (the cache is cleared)', async () => {
    const before = (await (await publicGet('/careers/page', KEY_MAIN)).json()).data.hero.title;
    const res = await adminReq(hr, 'PATCH', pageUrl(), { heroTitle: 'QA careers title' });
    expect(res.status).toBe(200);
    expect((await res.json()).data.heroTitle).toBe('QA careers title');
    expect((await (await publicGet('/careers/page', KEY_MAIN)).json()).data.hero.title).toBe(
      'QA careers title',
    );
    await adminReq(hr, 'PATCH', pageUrl(), { heroTitle: before });
  });

  it('settings never reach the website', async () => {
    await adminReq(hr, 'PATCH', pageUrl(), { hiringEmail: 'jobs@example.test', retentionMonths: 6 });
    const text = await (await publicGet('/careers/page', KEY_MAIN)).text();
    expect(text).not.toContain('jobs@example.test');
    expect(text).not.toContain('retention');
    await adminReq(hr, 'PATCH', pageUrl(), { hiringEmail: null, retentionMonths: 12 });
  });

  it('the why picture must be 4:5 and big enough; width and height go together', async () => {
    let res = await json(
      await adminReq(hr, 'PATCH', pageUrl(), { whyImageWidth: 1600, whyImageHeight: 1067 }),
    );
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe('whyImageWidth');
    expect(res.body.error.details[0].message).toMatch(/4:5/);
    res = await json(await adminReq(hr, 'PATCH', pageUrl(), { whyImageWidth: 800, whyImageHeight: 1000 }));
    expect(res.body.error.details[0].message).toMatch(/at least 1200×1500/);
    res = await json(await adminReq(hr, 'PATCH', pageUrl(), { whyImageHeight: null }));
    expect(res.body.error.details[0].path).toBe('whyImageHeight');
    res = await json(await adminReq(hr, 'PATCH', pageUrl(), { whyImageUrl: 'javascript:alert(1)' }));
    expect(res.body.error.details[0].path).toBe('whyImageUrl');
  });

  it('unknown fields and wrong types are 400 on that field', async () => {
    let res = await json(await adminReq(hr, 'PATCH', pageUrl(), { heroTitle: 'x'.repeat(201) }));
    expect(res.body.error.details[0].path).toBe('heroTitle');
    res = await json(await adminReq(hr, 'PATCH', pageUrl(), { retentionMonths: 0 }));
    expect(res.body.error.details[0].path).toBe('retentionMonths');
    res = await json(await adminReq(hr, 'PATCH', pageUrl(), { siteId: p1Id }));
    expect(res.status).toBe(400);
  });

  it('the gallery has exactly 3 pictures of 3:2, each chip with both its icon and text', async () => {
    const saved = (await (await adminReq(hr, 'GET', pageUrl())).json()).data.lists.gallery;
    const pic = { imageUrl: '/images/careers/x.webp', imageAlt: '', imageWidth: 1800, imageHeight: 1200 };
    let res = await json(await adminReq(hr, 'PUT', `${pageUrl()}/lists/gallery`, { items: [pic, pic] }));
    expect(res.body.error.details[0].path).toBe('items');
    res = await json(
      await adminReq(hr, 'PUT', `${pageUrl()}/lists/gallery`, {
        items: [{ ...pic, imageHeight: 1800 }, pic, { ...pic, chipIcon: 'LuGlobe' }],
      }),
    );
    expect(res.body.error.details.map((d: { path: string }) => d.path).sort()).toEqual([
      'items.0.imageWidth',
      'items.2.chipText',
    ]);
    res = await json(await adminReq(hr, 'PUT', `${pageUrl()}/lists/gallery`, { items: [pic, pic, pic] }));
    expect(res.status).toBe(200);
    const page = (await (await publicGet('/careers/page', KEY_MAIN)).json()).data;
    expect(page.hero.gallery.map((g: { image: { url: string } }) => g.image.url)).toEqual(
      Array(3).fill(pic.imageUrl),
    );
    await adminReq(hr, 'PUT', `${pageUrl()}/lists/gallery`, { items: saved });
  });

  it('icon lists check the icon name and keep their order', async () => {
    const saved = (await (await adminReq(hr, 'GET', pageUrl())).json()).data.lists.benefits;
    let res = await json(
      await adminReq(hr, 'PUT', `${pageUrl()}/lists/benefits`, {
        items: [{ title: 'A', icon: 'NotAnIcon' }],
      }),
    );
    expect(res.body.error.details[0].path).toBe('items.0.icon');
    res = await json(
      await adminReq(hr, 'PUT', `${pageUrl()}/lists/benefits`, {
        items: [
          { title: 'Second', icon: 'LuGlobe', tone: 's' },
          { title: 'First', icon: 'LuHeart' },
        ],
      }),
    );
    expect(res.status).toBe(200);
    const page = (await (await publicGet('/careers/page', KEY_MAIN)).json()).data;
    expect(page.benefits.items).toEqual([
      { title: 'Second', text: '', icon: 'LuGlobe', tone: 's' },
      { title: 'First', text: '', icon: 'LuHeart', tone: 'p' },
    ]);
    expect(page.jobPage.apply.checklist.length).toBeGreaterThan(0); // other lists untouched
    await adminReq(hr, 'PUT', `${pageUrl()}/lists/benefits`, { items: saved });
    expect((await adminReq(hr, 'PUT', `${pageUrl()}/lists/nope`, { items: [] })).status).toBe(400);
  });

  it('a website without a page reads empty texts, and the first save makes the page', async () => {
    const empty = (await (await adminReq(hr, 'GET', `/careers/page/${p1Id}`)).json()).data;
    expect(empty).toMatchObject({ saved: false, heroTitle: '', indexable: false, retentionMonths: 12 });
    expect(empty.lists.faqs).toEqual([]);
    expect(
      (await adminReq(hr, 'PATCH', `/careers/page/${p1Id}`, { heroTitle: 'Portfolio careers' })).status,
    ).toBe(200);
    const page = (await (await publicGet('/careers/page', KEY_P1)).json()).data;
    expect(page.hero.title).toBe('Portfolio careers');
    expect(page.stats).toEqual({ openJobs: 0, hiringTeams: 0, remoteJobs: 0 }); // no job is on portfolio-1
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
});
