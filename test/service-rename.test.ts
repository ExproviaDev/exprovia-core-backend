import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { asc, eq, inArray, like } from 'drizzle-orm';
import { db } from '../src/config/db';
import { contentSiteMappings, locationPages, services, sites } from '../src/db/schema';
import { sha256 } from '../src/lib/crypto';
import { SiteRegistry } from '../src/services/siteRegistry.service';
import { adminReq, loginAs, publicGet } from './helpers';

const KEY = 'exp_test_qa-rename-key';

const svc = (slug: string) => ({
  slug,
  title: `QA ${slug}`,
  shortDescription: 'Rename test service',
  fullContentHtml: '<p>x</p>',
  seoMetadata: { metaTitle: 't', metaDescription: 'd', keywords: [] },
});

const page = (serviceId: string, serviceSlug: string, citySlug: string) => ({
  serviceId,
  citySlug,
  fullSlug: `${serviceSlug}-${citySlug}`,
  cityName: citySlug,
  countryCode: 'BD',
  localizedTitle: `QA in ${citySlug}`,
  localizedContentHtml: '<p>x</p>',
  schemaJson: {},
});

describe('renaming a service renames its city pages', () => {
  const calls: string[][] = [];
  const web: Server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      calls.push(JSON.parse(body).paths);
      res.writeHead(200).end('{}');
    });
  });
  let writer: string;
  let siteId: string;
  let serviceId: string;
  let otherId: string;

  const fullSlugs = async () =>
    (
      await db
        .select({ s: locationPages.fullSlug })
        .from(locationPages)
        .where(eq(locationPages.serviceId, serviceId))
        .orderBy(asc(locationPages.citySlug))
    ).map((r) => r.s);

  beforeAll(async () => {
    await new Promise<void>((ok) => web.listen(0, '127.0.0.1', ok));
    writer = await loginAs('writer@exprovia.test');
    const [site] = await db
      .insert(sites)
      .values({
        name: 'QA rename',
        slug: 'qa-rename',
        apiKeyHash: sha256(KEY),
        apiKeyPrefix: KEY.slice(0, 14),
        revalidationUrl: `http://127.0.0.1:${(web.address() as AddressInfo).port}/api/revalidate`,
        revalidationSecret: 'secret-qa-rename',
      })
      .returning({ id: sites.id });
    siteId = site!.id;
    SiteRegistry.invalidate();

    const [a, b] = await db
      .insert(services)
      .values([svc('qa-ren'), svc('qa-ren-other')])
      .returning({ id: services.id });
    serviceId = a!.id;
    otherId = b!.id;
    const pages = await db
      .insert(locationPages)
      .values([
        page(serviceId, 'qa-ren', 'dhaka'),
        page(serviceId, 'qa-ren', 'sylhet'),
        // makes "qa-ren-other-dhaka" taken, for the clash test
        page(otherId, 'qa-ren-other', 'dhaka'),
      ])
      .returning({ id: locationPages.id });
    // the site shows only the Dhaka page (not the service itself)
    await db.insert(contentSiteMappings).values({ siteId, entityType: 'LOCATION', entityId: pages[0]!.id });
  });

  afterAll(async () => {
    await db.delete(services).where(like(services.slug, 'qa-ren%')); // pages cascade
    await db.delete(sites).where(eq(sites.id, siteId)); // mappings + logs cascade
    SiteRegistry.invalidate();
    await new Promise<void>((ok) => web.close(() => ok()));
  });

  it('a new service slug moves every city page to "<new slug>-<city>"', async () => {
    expect((await publicGet('/locations/qa-ren-dhaka', KEY)).status).toBe(200); // now cached
    calls.length = 0;

    const res = await adminReq(writer, 'PATCH', `/services/${serviceId}`, { slug: 'qa-ren-new' });
    expect(res.status).toBe(200);
    expect(await fullSlugs()).toEqual(['qa-ren-new-dhaka', 'qa-ren-new-sylhet']);

    // the website: the new URL works at once, the old one is gone
    expect((await publicGet('/locations/qa-ren-new-dhaka', KEY)).status).toBe(200);
    expect((await publicGet('/locations/qa-ren-dhaka', KEY)).status).toBe(404);
  });

  it('tells the site that shows a city page to refresh the old and the new URL', async () => {
    const end = Date.now() + 3000;
    while (!calls.some((p) => p.includes('/locations/qa-ren-new-dhaka')) && Date.now() < end)
      await new Promise((r) => setTimeout(r, 25));
    const paths = calls.flat();
    expect(paths).toEqual(
      expect.arrayContaining(['/locations', '/locations/qa-ren-dhaka', '/locations/qa-ren-new-dhaka']),
    );
  });

  it('a slug whose city pages would clash with existing ones → 409, and nothing changes', async () => {
    // "qa-ren-other" + "-dhaka" is already the other service's page
    const res = await adminReq(writer, 'PATCH', `/services/${serviceId}`, { slug: 'qa-ren-other' });
    expect(res.status).toBe(409);
    const [row] = await db.select({ slug: services.slug }).from(services).where(eq(services.id, serviceId));
    expect(row!.slug).toBe('qa-ren-new');
    expect(await fullSlugs()).toEqual(['qa-ren-new-dhaka', 'qa-ren-new-sylhet']);
  });

  it('an edit without a new slug leaves the city pages alone', async () => {
    const before = await db
      .select({ id: locationPages.id, updatedAt: locationPages.updatedAt })
      .from(locationPages)
      .where(eq(locationPages.serviceId, serviceId));
    await adminReq(writer, 'PATCH', `/services/${serviceId}`, {
      title: 'QA renamed title',
      slug: 'qa-ren-new',
    });
    const after = await db
      .select({ id: locationPages.id, updatedAt: locationPages.updatedAt })
      .from(locationPages)
      .where(
        inArray(
          locationPages.id,
          before.map((b) => b.id),
        ),
      );
    expect(after.map((a) => a.updatedAt.getTime()).sort()).toEqual(
      before.map((b) => b.updatedAt.getTime()).sort(),
    );
    expect(await fullSlugs()).toEqual(['qa-ren-new-dhaka', 'qa-ren-new-sylhet']);
  });
});
