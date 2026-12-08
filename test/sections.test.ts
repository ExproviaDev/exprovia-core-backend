import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '../src/config/db';
import { caseStudies, siteSections, sites } from '../src/db/schema';
import { adminReq, loginAs } from './helpers';

const MISSING = '00000000-0000-4000-8000-000000000000';
const goodMenu = [{ title: 'Services', items: [{ label: 'Cloud', slug: '/services/cloud' }] }];

describe('site sections admin', () => {
  let writer: string;
  let leadsMgr: string;
  let siteId: string;
  let menuId: string;

  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
    leadsMgr = await loginAs('leads@exprovia.test');
    const [site] = await db.select({ id: sites.id }).from(sites).where(eq(sites.slug, 'portfolio-5'));
    siteId = site!.id;
  });
  afterAll(async () => {
    await db.delete(siteSections).where(eq(siteSections.siteId, siteId)); // portfolio-5 has no seeded sections
  });

  const put = (body: object, id = siteId) => adminReq(writer, 'PUT', `/sections/site/${id}`, body);

  it('rejects a wrong mega menu shape on PUT', async () => {
    const res = await put({
      sectionType: 'NAVIGATION',
      sectionKey: 'megaMenu',
      content: [{ title: 'Services', items: [{ label: 'Cloud', slug: 'no-leading-slash' }] }],
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error.details[0].path).toBe('content.0.items.0.slug');
  });

  it('upserts: the same key twice gives one row', async () => {
    const first = await put({ sectionType: 'HOMEPAGE', sectionKey: 'qaHero', content: { title: 'One' } });
    expect(first.status).toBe(200);
    const second = await put({
      sectionType: 'HOMEPAGE',
      sectionKey: 'qaHero',
      content: { title: 'Two' },
      displayOrder: 3,
    });
    const { data } = await second.json();
    expect(data.id).toBe((await first.json()).data.id);
    expect(data.content).toEqual({ title: 'Two' });
    const rows = await db
      .select()
      .from(siteSections)
      .where(and(eq(siteSections.siteId, siteId), eq(siteSections.sectionKey, 'qaHero')));
    expect(rows).toHaveLength(1);
  });

  it('lists a site’s sections and 404s for an unknown site', async () => {
    const res = await adminReq(writer, 'GET', `/sections/site/${siteId}`);
    const keys = (await res.json()).data.map((s: { sectionKey: string }) => s.sectionKey);
    expect(keys).toEqual(['qaHero']);
    expect((await put({ sectionType: 'HOMEPAGE', sectionKey: 'x', content: {} }, MISSING)).status).toBe(404);
  });

  it('PATCH checks the mega menu shape too and rejects an empty body', async () => {
    const created = await put({ sectionType: 'NAVIGATION', sectionKey: 'megaMenu', content: goodMenu });
    expect(created.status).toBe(200);
    menuId = (await created.json()).data.id;
    const bad = await adminReq(writer, 'PATCH', `/sections/${menuId}`, { content: [{ title: '' }] });
    expect(bad.status).toBe(400);
    expect((await adminReq(writer, 'PATCH', `/sections/${menuId}`, {})).status).toBe(400);
    const ok = await adminReq(writer, 'PATCH', `/sections/${menuId}`, { content: goodMenu });
    expect(ok.status).toBe(200);
    expect((await ok.json()).data.content).toEqual(goodMenu);
  });

  it('gives a writer the site picker without keys or origins', async () => {
    const res = await adminReq(writer, 'GET', '/sections/sites');
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.map((s: { id: string }) => s.id)).toContain(siteId);
    expect(Object.keys(data[0]).sort()).toEqual(['id', 'isActive', 'name', 'slug']);
  });

  it('lead manager cannot change sections', async () => {
    expect((await adminReq(leadsMgr, 'GET', `/sections/site/${siteId}`)).status).toBe(403);
    expect((await adminReq(leadsMgr, 'GET', '/sections/sites')).status).toBe(403);
  });

  it('deletes a section', async () => {
    const [hero] = await db
      .select({ id: siteSections.id })
      .from(siteSections)
      .where(and(eq(siteSections.siteId, siteId), eq(siteSections.sectionKey, 'qaHero')));
    expect((await adminReq(writer, 'DELETE', `/sections/${hero!.id}`)).status).toBe(200);
    expect((await adminReq(writer, 'DELETE', `/sections/${hero!.id}`)).status).toBe(404);
  });
});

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
