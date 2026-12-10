import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { count, eq } from 'drizzle-orm';
import { db } from '../src/config/db';
import { contentSiteMappings, locationPages, services, sites } from '../src/db/schema';
import { adminReq, loginAs, serviceValues } from './helpers';

const MISSING = '00000000-0000-4000-8000-000000000000';

describe('location pages admin', () => {
  let writer: string;
  let leadsMgr: string;
  let serviceId: string;
  let locId: string;

  const item = (city: string, extra: object = {}) => ({
    serviceId,
    citySlug: city,
    cityName: `City ${city}`,
    countryCode: 'bd',
    localizedTitle: `Loc test in ${city}`,
    localizedContentHtml: '<p>hi</p><script>alert(1)</script>',
    schemaJson: { '@type': 'Service' },
    ...extra,
  });
  const countForService = async () =>
    (await db.select({ n: count() }).from(locationPages).where(eq(locationPages.serviceId, serviceId)))[0]!.n;

  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
    leadsMgr = await loginAs('leads@exprovia.test');
    const [svc] = await db
      .insert(services)
      .values(
        await serviceValues({
          slug: 'loc-test',
          title: 'Loc Test',
          shortDescription: 'Service for location tests.',
        }),
      )
      .returning({ id: services.id });
    serviceId = svc!.id;
  });
  afterAll(async () => {
    await db.delete(services).where(eq(services.id, serviceId)); // cascade deletes its location pages
  });

  it('creates a page: fullSlug from service + city, country upper case, html cleaned', async () => {
    const res = await adminReq(writer, 'POST', '/locations', item('dhaka'));
    expect(res.status).toBe(201);
    const { data } = await res.json();
    locId = data.id;
    expect(data.fullSlug).toBe('loc-test-dhaka');
    expect(data.countryCode).toBe('BD');
    expect(data.localizedContentHtml).toBe('<p>hi</p>');
  });

  it('rejects an unknown service and a duplicate city', async () => {
    expect((await adminReq(writer, 'POST', '/locations', item('x', { serviceId: MISSING }))).status).toBe(
      400,
    );
    expect((await adminReq(writer, 'POST', '/locations', item('dhaka'))).status).toBe(409);
  });

  it('bulk imports 200 pages in one request, then skips them the second time', async () => {
    const items = Array.from({ length: 200 }, (_, i) => item(`c${i}`));
    const first = await adminReq(writer, 'POST', '/locations/bulk', { items });
    expect(first.status).toBe(201);
    expect((await first.json()).data).toEqual({ received: 200, written: 200, skipped: 0, mode: 'skip' });

    const again = await adminReq(writer, 'POST', '/locations/bulk', { items });
    expect((await again.json()).data).toMatchObject({ written: 0, skipped: 200 });
    expect(await countForService()).toBe(201);
  });

  it('bulk upsert updates pages that already exist', async () => {
    const res = await adminReq(writer, 'POST', '/locations/bulk', {
      mode: 'upsert',
      items: [item('c0', { localizedTitle: 'Updated title' })],
    });
    expect((await res.json()).data).toMatchObject({ written: 1, skipped: 0, mode: 'upsert' });
    const [row] = await db.select().from(locationPages).where(eq(locationPages.fullSlug, 'loc-test-c0'));
    expect(row!.localizedTitle).toBe('Updated title');
  });

  it('bulk saves nothing when one item is wrong', async () => {
    const before = await countForService();
    const bad = await adminReq(writer, 'POST', '/locations/bulk', {
      items: [item('new-1'), item('new-2', { serviceId: MISSING })],
    });
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.details).toEqual([{ index: 1, message: 'serviceId does not exist' }]);

    const dup = await adminReq(writer, 'POST', '/locations/bulk', { items: [item('new-3'), item('new-3')] });
    expect(dup.status).toBe(400);

    const invalid = await adminReq(writer, 'POST', '/locations/bulk', {
      items: [item('new-4'), item('Bad City')],
    });
    expect(invalid.status).toBe(400);
    expect(await countForService()).toBe(before);
  });

  it('lists with service filter, search and sort', async () => {
    const res = await adminReq(
      writer,
      'GET',
      `/locations?serviceId=${serviceId}&q=dhaka&sortBy=cityName&sortOrder=asc`,
    );
    const body = await res.json();
    expect(body.data.map((l: { fullSlug: string }) => l.fullSlug)).toEqual(['loc-test-dhaka']);
    expect(body.data[0]).not.toHaveProperty('localizedContentHtml');
    expect((await adminReq(writer, 'GET', '/locations?sortBy=schemaJson')).status).toBe(400);
  });

  it('changing the city slug changes the full slug; other fields stay', async () => {
    const res = await adminReq(writer, 'PATCH', `/locations/${locId}`, { citySlug: 'dhaka-north' });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.fullSlug).toBe('loc-test-dhaka-north');
    expect(data.localizedTitle).toBe('Loc test in dhaka');
    expect((await adminReq(writer, 'PATCH', `/locations/${locId}`, {})).status).toBe(400);
  });

  it('lead manager cannot touch location pages', async () => {
    expect((await adminReq(leadsMgr, 'GET', '/locations')).status).toBe(403);
    expect((await adminReq(leadsMgr, 'POST', '/locations/bulk', { items: [item('z')] })).status).toBe(403);
  });

  it('delete removes the page and its mappings', async () => {
    const [site] = await db.select({ id: sites.id }).from(sites).limit(1);
    await db
      .insert(contentSiteMappings)
      .values({ siteId: site!.id, entityType: 'LOCATION', entityId: locId });
    expect((await adminReq(writer, 'DELETE', `/locations/${locId}`)).status).toBe(200);
    expect(
      await db.select().from(contentSiteMappings).where(eq(contentSiteMappings.entityId, locId)),
    ).toHaveLength(0);
    expect((await adminReq(writer, 'GET', `/locations/${locId}`)).status).toBe(404);
  });
});

// fullSlug = "<service>-<city>": "qa-web" + "design-dhaka" and "qa-web-design" + "dhaka" collide
describe('location pages: two services, one address', () => {
  let writer: string;
  let webId: string;
  let webDesignId: string;
  const page = (serviceId: string, citySlug: string) => ({
    serviceId,
    citySlug,
    cityName: 'Dhaka',
    countryCode: 'bd',
    localizedTitle: `Page for ${citySlug}`,
    localizedContentHtml: '<p>Original</p>',
    schemaJson: {},
  });

  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
    const rows = await db
      .insert(services)
      .values([
        await serviceValues({ slug: 'qa-web', title: 'QA Web' }),
        await serviceValues({ slug: 'qa-web-design', title: 'QA Web Design' }),
      ])
      .returning({ id: services.id, slug: services.slug });
    webId = rows.find((r) => r.slug === 'qa-web')!.id;
    webDesignId = rows.find((r) => r.slug === 'qa-web-design')!.id;
    const res = await adminReq(writer, 'POST', '/locations', page(webId, 'design-dhaka'));
    expect(res.status).toBe(201);
  });

  afterAll(async () => {
    await db.delete(locationPages).where(eq(locationPages.fullSlug, 'qa-web-design-dhaka'));
    for (const id of [webId, webDesignId]) await db.delete(services).where(eq(services.id, id));
  });

  it('bulk upsert refuses instead of overwriting the other service’s page', async () => {
    const res = await adminReq(writer, 'POST', '/locations/bulk', {
      mode: 'upsert',
      items: [{ ...page(webDesignId, 'dhaka'), localizedContentHtml: '<p>Overwritten</p>' }],
    });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('SLUG_TAKEN');
    const [row] = await db
      .select()
      .from(locationPages)
      .where(eq(locationPages.fullSlug, 'qa-web-design-dhaka'));
    expect(row).toMatchObject({
      serviceId: webId,
      citySlug: 'design-dhaka',
      localizedContentHtml: '<p>Original</p>',
    });
  });

  it('single create explains the clash', async () => {
    const res = await adminReq(writer, 'POST', '/locations', page(webDesignId, 'dhaka'));
    expect(res.status).toBe(409);
    expect((await res.json()).error.details[0].path).toBe('citySlug');
  });

  it('upserting the same service and city still updates it', async () => {
    const res = await adminReq(writer, 'POST', '/locations/bulk', {
      mode: 'upsert',
      items: [{ ...page(webId, 'design-dhaka'), localizedContentHtml: '<p>Updated</p>' }],
    });
    expect(res.status).toBe(201);
    const [row] = await db
      .select()
      .from(locationPages)
      .where(eq(locationPages.fullSlug, 'qa-web-design-dhaka'));
    expect(row!.localizedContentHtml).toBe('<p>Updated</p>');
  });
});
