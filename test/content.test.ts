import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../src/config/db';
import { contentSiteMappings, locationPages, services, sites } from '../src/db/schema';
import { adminReq, loginAs } from './helpers';

const svc = {
  slug: 'test-service',
  title: 'Test Service',
  shortDescription: 'A service used in tests.',
  fullContentHtml: '<p>ok</p><script>alert(1)</script><img src="x.png" onerror="alert(1)">',
  seoMetadata: { metaTitle: 'Test', metaDescription: 'Test' },
};

describe('services admin CRUD', () => {
  let writer: string;
  let leadsMgr: string;
  let id: string;
  const created: string[] = [];

  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
    leadsMgr = await loginAs('leads@exprovia.test');
  });
  afterAll(async () => {
    if (created.length) await db.delete(services).where(inArray(services.id, created));
  });

  it('creates and sanitizes a service', async () => {
    const res = await adminReq(writer, 'POST', '/services', svc);
    expect(res.status).toBe(201);
    const { data } = await res.json();
    id = data.id;
    created.push(id);
    expect(data.fullContentHtml).toContain('<p>ok</p>');
    expect(data.fullContentHtml).not.toContain('<script>');
    expect(data.fullContentHtml).not.toContain('onerror');
    expect(data.seoMetadata.keywords).toEqual([]); // seoSchema default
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
      seoMetadata: { ...svc.seoMetadata, ogImage: 'javascript:alert(1)' },
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error.details[0].path).toBe('seoMetadata.ogImage');
  });

  it('lists with search and sort, without the full html', async () => {
    const res = await adminReq(writer, 'GET', '/services?q=test-serv&sortBy=title&sortOrder=asc');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.map((s: { slug: string }) => s.slug)).toEqual(['test-service']);
    expect(body.data[0]).not.toHaveProperty('fullContentHtml');
    expect(body.meta.total).toBe(1);
  });

  it('rejects an unknown sort column', async () => {
    expect((await adminReq(writer, 'GET', '/services?sortBy=fullContentHtml')).status).toBe(400);
  });

  it('updates only the fields sent and sanitizes new html', async () => {
    const res = await adminReq(writer, 'PATCH', `/services/${id}`, {
      title: 'Test Service Two',
      fullContentHtml: '<p>new</p><script>x</script>',
    });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.title).toBe('Test Service Two');
    expect(data.shortDescription).toBe(svc.shortDescription);
    expect(data.fullContentHtml).toBe('<p>new</p>');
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
