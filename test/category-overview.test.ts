import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '../src/config/db';
import { KEY_MAIN, adminReq, categoryId, loginAs, publicGet } from './helpers';

/*
 * A category page's Overview: typed tables, sent to the website as `details` in the shape it reads
 * (exprovia-web-frontend src/schemas/serviceCategory.schema.ts, serviceCategoryDetailsSchema).
 */

const get = async (path: string) => {
  const res = await publicGet(path, KEY_MAIN);
  expect(res.status, path).toBe(200);
  return (await res.json()).data;
};

describe('category Overview', () => {
  it('the AI agents category has the Overview the website showed from its mock (migration 0030)', async () => {
    const data = await get('/service-categories/ai-agents');
    expect(data.details).toEqual({
      title: 'AI agents and automation',
      accent: 'for real work',
      intro: [
        expect.stringMatching(/^We build AI agents/),
        expect.stringMatching(/^Each agent answers/),
        "We start with one process, measure it, and widen the agent's work only when it has earned it.",
      ],
      fit: [
        'Your team answers the same questions every day',
        'Leads wait hours for a first reply',
        'Work moves between tools by copy and paste',
        'You want automation you can check and control',
      ],
      benefits: [
        { title: 'Faster responses', text: expect.any(String) },
        { title: 'More qualified leads', text: expect.any(String) },
        { title: 'Less manual work', text: expect.any(String) },
        { title: 'People where it matters', text: expect.any(String) },
      ],
      approach: [
        { title: 'Map the process', text: expect.any(String) },
        { title: 'Build a working prototype', text: expect.any(String) },
        { title: 'Test with real cases', text: expect.any(String) },
        { title: 'Launch and improve', text: expect.any(String) },
      ],
    });
  });

  it('a category without an Overview sends details: null', async () => {
    expect((await get('/service-categories/ai-web-product')).details).toBeNull();
  });

  it('the list endpoints do not carry it (it is for the category page only)', async () => {
    const list = await get('/service-categories');
    for (const c of list) expect(c).not.toHaveProperty('details');
  });

  it('no Overview table has a json or jsonb column', async () => {
    const rows = await db.execute(sql`
      SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name LIKE 'service_categor%'
        AND data_type IN ('jsonb', 'json')`);
    expect([...rows]).toEqual([]);
  });
});

describe('admin: the Overview editor', () => {
  let writer = '';
  let web = '';
  const overview = {
    title: 'Web products',
    accent: 'that ship',
    intro: ['First paragraph.', 'Second paragraph.'],
    fit: ['You need a site', 'You need it soon'],
    benefits: [{ title: 'Fast', text: 'It is fast.' }],
    steps: [
      { title: 'Plan', text: 'We plan.' },
      { title: 'Build', text: 'We build.' },
    ],
  };
  const put = (body: unknown) => adminReq(writer, 'PUT', `/service-categories/${web}/overview`, body);

  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
    web = await categoryId('ai-web-product');
  });
  afterAll(async () => {
    await put({}); // back to no Overview
  });

  it('saves the whole Overview; the editor and the website get it back in order', async () => {
    const res = await put(overview);
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual(overview);
    const editor = (await (await adminReq(writer, 'GET', `/service-categories/${web}`)).json()).data;
    expect(editor.overview).toEqual(overview);
    const list = (await (await adminReq(writer, 'GET', '/service-categories')).json()).data;
    expect(list.find((x: { id: string }) => x.id === web).overviewTitle).toBe('Web products');
    const { steps, ...rest } = overview;
    expect((await get('/service-categories/ai-web-product')).details).toEqual({ ...rest, approach: steps });
  });

  it('saving again replaces the lists, in the order sent', async () => {
    const next = { ...overview, fit: ['Only one now'], steps: [...overview.steps].reverse(), benefits: [] };
    expect((await put(next)).status).toBe(200);
    const editor = (await (await adminReq(writer, 'GET', `/service-categories/${web}`)).json()).data;
    expect(editor.overview).toEqual(next);
  });

  it('an empty Overview turns it off on the website', async () => {
    expect((await put({ title: '', accent: '' })).status).toBe(200);
    expect((await get('/service-categories/ai-web-product')).details).toBeNull();
    const editor = (await (await adminReq(writer, 'GET', `/service-categories/${web}`)).json()).data;
    expect(editor.overview).toEqual({
      title: null,
      accent: null,
      intro: [],
      fit: [],
      benefits: [],
      steps: [],
    });
  });

  it('refuses lists without a title, empty or too long items, and too many; nothing changes', async () => {
    expect((await put(overview)).status).toBe(200);
    for (const [body, path] of [
      [{ ...overview, title: '' }, 'title'],
      [{ fit: ['A point'] }, 'title'],
      [{ ...overview, intro: [''] }, 'intro.0'],
      [{ ...overview, fit: ['x'.repeat(256)] }, 'fit.0'],
      [{ ...overview, benefits: [{ title: 'No text' }] }, 'benefits.0.text'],
      [{ ...overview, steps: Array.from({ length: 9 }, () => ({ title: 'S', text: 'T' })) }, 'steps'],
    ] as const) {
      const res = await put(body);
      expect(res.status, path).toBe(400);
      expect((await res.json()).error.details[0].path, path).toBe(path);
    }
    const editor = (await (await adminReq(writer, 'GET', `/service-categories/${web}`)).json()).data;
    expect(editor.overview).toEqual(overview);
  });

  it('404 for a missing category; a lead manager cannot', async () => {
    const missing = '00000000-0000-4000-8000-000000000000';
    expect((await adminReq(writer, 'PUT', `/service-categories/${missing}/overview`, overview)).status).toBe(
      404,
    );
    const leads = await loginAs('leads@exprovia.test');
    expect((await adminReq(leads, 'PUT', `/service-categories/${web}/overview`, overview)).status).toBe(403);
  });
});
