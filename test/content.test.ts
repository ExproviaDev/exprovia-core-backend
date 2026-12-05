import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../src/config/db';
import { contentSiteMappings, locationPages, services, sites } from '../src/db/schema';
import { adminReq, categoryId, loginAs } from './helpers';

// the card and the category are all a new service needs; categoryId is filled in beforeAll
const svc = {
  slug: 'test-service',
  title: 'Test Service',
  shortDescription: 'A service used in tests.',
  categoryId: '',
};

describe('services admin CRUD', () => {
  let writer: string;
  let leadsMgr: string;
  let id: string;
  const created: string[] = [];

  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
    leadsMgr = await loginAs('leads@exprovia.test');
    svc.categoryId = await categoryId();
  });
  afterAll(async () => {
    if (created.length) await db.delete(services).where(inArray(services.id, created));
  });

  it('creates a draft, with hero, SEO and CTA filled from the card', async () => {
    const res = await adminReq(writer, 'POST', '/services', svc);
    expect(res.status).toBe(201);
    const { data } = await res.json();
    id = data.id;
    created.push(id);
    expect(data).toMatchObject({
      status: 'draft',
      pagePublished: false,
      heroHeading: svc.title,
      heroIntro: svc.shortDescription,
      metaTitle: svc.title,
      metaDescription: svc.shortDescription,
      ctaLabel: 'Book a free consultation',
      ctaHref: '/#contact',
      keywords: [],
      cardPoints: [],
    });
    expect(data.categoryPosition).toBeGreaterThanOrEqual(0);
  });

  it('rejects duplicate slug with 409', async () => {
    const res = await adminReq(writer, 'POST', '/services', svc);
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('CONFLICT');
  });

  it('returns field errors', async () => {
    const res = await adminReq(writer, 'POST', '/services', { ...svc, slug: 'Bad Slug' });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.details[0].path).toBe('slug');
  });

  it('rejects a javascript: og image', async () => {
    const res = await adminReq(writer, 'POST', '/services', {
      ...svc,
      slug: 'og-test',
      ogImage: 'javascript:alert(1)',
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error.details[0].path).toBe('ogImage');
  });

  it('lists with search, sort and the category name, without the page fields', async () => {
    const res = await adminReq(writer, 'GET', '/services?q=test-serv&sortBy=title&sortOrder=asc');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.map((s: { slug: string }) => s.slug)).toEqual(['test-service']);
    expect(body.data[0]).not.toHaveProperty('heroIntro');
    expect(body.data[0]).toMatchObject({ status: 'draft', categoryName: 'AI Agents & Automation' });
    expect(body.meta.total).toBe(1);
  });

  it('rejects an unknown sort column', async () => {
    expect((await adminReq(writer, 'GET', '/services?sortBy=heroIntro')).status).toBe(400);
  });

  it('updates only the fields sent', async () => {
    const res = await adminReq(writer, 'PATCH', `/services/${id}`, { title: 'Test Service Two' });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.title).toBe('Test Service Two');
    expect(data.shortDescription).toBe(svc.shortDescription);
  });

  it('rejects an empty update with 400', async () => {
    expect((await adminReq(writer, 'PATCH', `/services/${id}`, {})).status).toBe(400);
  });

  it('returns 404 for a missing service', async () => {
    const missing = '00000000-0000-4000-8000-000000000000';
    expect((await adminReq(writer, 'GET', `/services/${missing}`)).status).toBe(404);
    expect((await adminReq(writer, 'DELETE', `/services/${missing}`)).status).toBe(404);
  });

  it('lead manager cannot read or write content', async () => {
    expect((await adminReq(leadsMgr, 'GET', '/services')).status).toBe(403);
    expect((await adminReq(leadsMgr, 'POST', '/services', { ...svc, slug: 'x-y' })).status).toBe(403);
  });

  it('delete removes its location pages and every mapping', async () => {
    const [site] = await db.select({ id: sites.id }).from(sites).limit(1);
    const [loc] = await db
      .insert(locationPages)
      .values({
        serviceId: id,
        citySlug: 'test-city',
        cityName: 'Test City',
        countryCode: 'BD',
        fullSlug: 'test-service-test-city',
        localizedTitle: 'Test in Test City',
        localizedContentHtml: '<p>x</p>',
        schemaJson: {},
      })
      .returning({ id: locationPages.id });
    await db.insert(contentSiteMappings).values([
      { siteId: site!.id, entityType: 'SERVICE', entityId: id },
      { siteId: site!.id, entityType: 'LOCATION', entityId: loc!.id },
    ]);

    const res = await adminReq(writer, 'DELETE', `/services/${id}`);
    expect(res.status).toBe(200);
    expect(await db.select().from(locationPages).where(eq(locationPages.id, loc!.id))).toHaveLength(0);
    const left = await db
      .select()
      .from(contentSiteMappings)
      .where(and(inArray(contentSiteMappings.entityId, [id, loc!.id])));
    expect(left).toHaveLength(0);
  });
});
