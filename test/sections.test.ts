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
    clientName: 'QA Client',
    title: 'QA Case Study',
    summary: 'A case study used in tests.',
    fullContentHtml: '<p>ok</p><img src="a.png" onerror="alert(1)">',
    metrics: [{ label: 'Speed', value: '2x' }],
  };

  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
  });
  afterAll(async () => {
    await db.delete(caseStudies).where(eq(caseStudies.slug, 'qa-case'));
  });

  it('creates with defaults and cleans html', async () => {
    const res = await adminReq(writer, 'POST', '/case-studies', cs);
    expect(res.status).toBe(201);
    const { data } = await res.json();
    id = data.id;
    expect(data.fullContentHtml).not.toContain('onerror');
    expect(data.coverImage).toBeNull();
    expect((await adminReq(writer, 'POST', '/case-studies', cs)).status).toBe(409);
  });

  it('PATCH without metrics keeps the old metrics', async () => {
    const res = await adminReq(writer, 'PATCH', `/case-studies/${id}`, { title: 'QA Case Study Two' });
    const { data } = await res.json();
    expect(data.title).toBe('QA Case Study Two');
    expect(data.metrics).toEqual(cs.metrics);
  });

  it('only takes http(s) cover images', async () => {
    const bad = await adminReq(writer, 'PATCH', `/case-studies/${id}`, { coverImage: 'javascript:alert(1)' });
    expect(bad.status).toBe(400);
    const ok = await adminReq(writer, 'PATCH', `/case-studies/${id}`, {
      coverImage: 'https://cdn.example.com/a.png',
    });
    expect(ok.status).toBe(200);
  });

  it('searches by client name and sorts by a whitelisted column', async () => {
    const res = await adminReq(writer, 'GET', '/case-studies?q=qa+cli&sortBy=clientName&sortOrder=asc');
    expect((await res.json()).data.map((c: { slug: string }) => c.slug)).toEqual(['qa-case']);
    expect((await adminReq(writer, 'GET', '/case-studies?sortBy=summary')).status).toBe(400);
  });

  it('deletes and then 404s', async () => {
    expect((await adminReq(writer, 'DELETE', `/case-studies/${id}`)).status).toBe(200);
    expect((await adminReq(writer, 'GET', `/case-studies/${id}`)).status).toBe(404);
  });
});
