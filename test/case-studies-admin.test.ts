import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../src/config/db';
import { caseStudies } from '../src/db/schema';
import { adminReq, loginAs } from './helpers';

describe('case studies admin', () => {
  let writer: string;
  let id: string;
  const cs = {
    slug: 'qa-case',
    client: 'QA Client',
    headline: 'QA Case Study',
    summary: 'A case study used in tests.',
  };

  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
  });
  afterAll(async () => {
    await db.delete(caseStudies).where(eq(caseStudies.slug, 'qa-case'));
  });

  it('creates a draft with empty optional fields, and 409s a taken slug', async () => {
    const res = await adminReq(writer, 'POST', '/case-studies', cs);
    expect(res.status).toBe(201);
    const { data } = await res.json();
    id = data.id;
    expect(data).toMatchObject({ status: 'draft', coverUrl: null, demo: false });
    expect((await adminReq(writer, 'POST', '/case-studies', cs)).status).toBe(409);
  });

  it('PATCH changes only what it is sent', async () => {
    const res = await adminReq(writer, 'PATCH', `/case-studies/${id}`, { headline: 'QA Case Study Two' });
    const { data } = await res.json();
    expect(data).toMatchObject({ headline: 'QA Case Study Two', client: cs.client, summary: cs.summary });
  });

  it('only takes a site path or an https:// cover', async () => {
    for (const coverUrl of ['javascript:alert(1)', 'http://cdn.example.com/a.png', '//evil.example/a.png'])
      expect((await adminReq(writer, 'PATCH', `/case-studies/${id}`, { coverUrl })).status).toBe(400);
    for (const coverUrl of ['https://res.cloudinary.com/x/a.webp', '/images/a.webp'])
      expect((await adminReq(writer, 'PATCH', `/case-studies/${id}`, { coverUrl })).status).toBe(200);
  });

  it('searches by client name and filters by status', async () => {
    const res = await adminReq(writer, 'GET', '/case-studies?q=qa+cli');
    expect((await res.json()).data.map((c: { slug: string }) => c.slug)).toEqual(['qa-case']);
    const pub = await (await adminReq(writer, 'GET', '/case-studies?q=qa+cli&status=published')).json();
    expect(pub.data).toEqual([]);
    expect((await adminReq(writer, 'GET', '/case-studies?status=nope')).status).toBe(400);
  });

  it('deletes and then 404s', async () => {
    expect((await adminReq(writer, 'DELETE', `/case-studies/${id}`)).status).toBe(200);
    expect((await adminReq(writer, 'GET', `/case-studies/${id}`)).status).toBe(404);
  });
});
