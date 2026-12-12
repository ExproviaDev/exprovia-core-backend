import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import { db } from '../src/config/db';
import { contentSiteMappings, locationPages, revalidationLogs, services, sites } from '../src/db/schema';
import { ALL_TAGS, Revalidation, tagsForEntity } from '../src/services/revalidation.service';
import { adminReq, loginAs, serviceValues } from './helpers';

type Call = { secret: string; auth: string; tags: string[] };

/** A stand-in website: records every revalidate call; `status` decides its answer */
function receiver() {
  const calls: Call[] = [];
  let status = 200;
  const server: Server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      calls.push({
        secret: String(req.headers['x-revalidation-secret']),
        auth: String(req.headers.authorization),
        tags: JSON.parse(body).tags,
      });
      res.writeHead(status).end('{}');
    });
  });
  return {
    calls,
    setStatus: (s: number) => (status = s),
    url: () => `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/revalidate`,
    start: () => new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok)),
    stop: () => new Promise<void>((ok) => server.close(() => ok())),
  };
}

/** dispatch() is fire-and-forget, so wait until the calls arrive (or give up) */
async function waitFor(check: () => boolean, ms = 3000) {
  const end = Date.now() + ms;
  while (!check() && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
}

const mkSite = (slug: string, url: string | null, secret: string) => ({
  name: `QA ${slug}`,
  slug,
  apiKeyHash: `hash-${slug}`.padEnd(64, '0'),
  apiKeyPrefix: 'qa_test',
  revalidationUrl: url,
  revalidationSecret: secret,
});

describe('revalidation', () => {
  const web = receiver();
  let admin: string;
  let writer: string;
  let mappedSite: string; // shows the test service
  let otherSite: string; // has a webhook, but not the test service
  let deadSite: string; // webhook points at a closed port
  let serviceId: string;
  let locationId: string;

  beforeAll(async () => {
    await web.start();
    admin = await loginAs('admin@exprovia.test');
    writer = await loginAs('writer@exprovia.test');
    const rows = await db
      .insert(sites)
      .values([
        mkSite('qa-reval-mapped', web.url(), 'secret-mapped'),
        mkSite('qa-reval-other', web.url(), 'secret-other'),
        mkSite('qa-reval-dead', 'http://127.0.0.1:1/api/revalidate', 'secret-dead'),
      ])
      .returning({ id: sites.id });
    [mappedSite, otherSite, deadSite] = rows.map((r) => r.id) as [string, string, string];
    const [svc] = await db
      .insert(services)
      .values(
        await serviceValues({
          slug: 'qa-reval-service',
          title: 'QA Reval',
          shortDescription: 'Revalidation test service',
        }),
      )
      .returning({ id: services.id });
    serviceId = svc!.id;
    const [loc] = await db
      .insert(locationPages)
      .values({
        serviceId,
        citySlug: 'dhaka',
        fullSlug: 'qa-reval-service-dhaka',
        cityName: 'Dhaka',
        countryCode: 'BD',
        localizedTitle: 'QA Reval in Dhaka',
        localizedContentHtml: '<p>x</p>',
        schemaJson: {},
      })
      .returning({ id: locationPages.id });
    locationId = loc!.id;
    await db.insert(contentSiteMappings).values([
      { siteId: mappedSite, entityType: 'SERVICE', entityId: serviceId },
      { siteId: otherSite, entityType: 'LOCATION', entityId: locationId },
    ]);
  });

  afterAll(async () => {
    await db.delete(services).where(eq(services.slug, 'qa-reval-service')); // after the delete test: no-op
    await db.delete(sites).where(inArray(sites.id, [mappedSite, otherSite, deadSite])); // logs cascade
    await web.stop();
  });

  it('maps an entity to the website cache tags its data lives under', async () => {
    expect(await tagsForEntity('SERVICE', serviceId)).toEqual([
      'bootstrap',
      'services',
      'service-categories',
      'service-pages',
      'lead-form-options',
      'service-page:qa-reval-service',
    ]);
    expect(await tagsForEntity('LOCATION', locationId)).toEqual([
      'locations',
      'location:qa-reval-service-dhaka',
    ]);
  });

  it('a manual trigger calls the site with its secret and is logged', async () => {
    const res = await adminReq(admin, 'POST', `/revalidation/${mappedSite}`, { tags: ['service-pages'] });
    expect(res.status).toBe(200);
    const [result] = (await res.json()).data;
    expect(result).toMatchObject({ siteId: mappedSite, ok: true, statusCode: 200, error: null });
    expect(web.calls.at(-1)).toEqual({
      secret: 'secret-mapped',
      auth: 'Bearer secret-mapped', // what the website's /api/revalidate reads
      tags: ['service-pages'],
    });

    const logs = await (await adminReq(admin, 'GET', `/revalidation/logs?siteId=${mappedSite}`)).json();
    // the log's paths column holds the tags that were sent
    expect(logs.data[0]).toMatchObject({ reason: 'manual', ok: true, paths: ['service-pages'] });
    expect(logs.meta.total).toBe(1);
  });

  it('no tags means every tag (the whole site)', async () => {
    await adminReq(admin, 'POST', `/revalidation/${mappedSite}`, {});
    expect(web.calls.at(-1)?.tags).toEqual(ALL_TAGS);
  });

  it('logs ok:false for a failing or unreachable website, and answers fast', async () => {
    web.setStatus(500);
    const failed = (await (await adminReq(admin, 'POST', `/revalidation/${mappedSite}`, {})).json()).data[0];
    web.setStatus(200);
    expect(failed).toMatchObject({ ok: false, statusCode: 500, error: 'HTTP 500' });

    const started = Date.now();
    const dead = (await (await adminReq(admin, 'POST', `/revalidation/${deadSite}`, {})).json()).data[0];
    expect(dead).toMatchObject({ ok: false, statusCode: null });
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('editing a service calls only the sites that show it or its city pages, with old and new tags', async () => {
    web.calls.length = 0;
    const res = await adminReq(writer, 'PATCH', `/services/${serviceId}`, { slug: 'qa-reval-renamed' });
    expect(res.status).toBe(200); // answered without waiting for the website
    await waitFor(() => web.calls.length >= 2);
    await new Promise((r) => setTimeout(r, 150)); // room for a wrong extra call to show up
    // one call per site: the service's site, and the site that shows its Dhaka page (the dead site: none)
    expect(web.calls.map((c) => c.secret).sort()).toEqual(['secret-mapped', 'secret-other']);
    const bySecret = Object.fromEntries(web.calls.map((c) => [c.secret, c.tags]));
    expect(bySecret['secret-mapped']).toEqual(
      expect.arrayContaining(['service-page:qa-reval-service', 'service-page:qa-reval-renamed']),
    );
    expect(bySecret['secret-other']).toEqual(
      expect.arrayContaining(['location:qa-reval-service-dhaka', 'location:qa-reval-renamed-dhaka']),
    );

    // a plain edit (no new slug) does not touch the city pages' sites
    web.calls.length = 0;
    await adminReq(writer, 'PATCH', `/services/${serviceId}`, { title: 'QA Reval edited' });
    await waitFor(() => web.calls.length > 0);
    await new Promise((r) => setTimeout(r, 150));
    expect(web.calls.map((c) => c.secret)).toEqual(['secret-mapped']);

    // a draft is on no website: editing it calls nobody
    await adminReq(writer, 'POST', `/services/${serviceId}/unpublish`);
    await waitFor(() => web.calls.length > 0);
    await new Promise((r) => setTimeout(r, 150));
    web.calls.length = 0;
    await adminReq(writer, 'PUT', `/services/${serviceId}/faqs`, {
      items: [{ question: 'Q?', answer: 'A' }],
    });
    await new Promise((r) => setTimeout(r, 200));
    expect(web.calls).toEqual([]);
    await adminReq(writer, 'POST', `/services/${serviceId}/publish`);
    await waitFor(() => web.calls.length > 0);
    await new Promise((r) => setTimeout(r, 150));

    web.calls.length = 0;
    await adminReq(writer, 'PATCH', `/services/${serviceId}`, { slug: 'qa-reval-service' });
  });

  it('deleting a service also refreshes the sites that showed its city pages', async () => {
    await waitFor(() => web.calls.length >= 2); // the slug put back above
    await new Promise((r) => setTimeout(r, 100));
    web.calls.length = 0;
    expect((await adminReq(writer, 'DELETE', `/services/${serviceId}`)).status).toBe(200);
    await waitFor(() => web.calls.length >= 2);
    const bySecret = Object.fromEntries(web.calls.map((c) => [c.secret, c.tags]));
    expect(Object.keys(bySecret).sort()).toEqual(['secret-mapped', 'secret-other']);
    expect(bySecret['secret-other']).toContain('location:qa-reval-service-dhaka');
  });

  it('is super admin only and checks its input', async () => {
    expect((await adminReq(writer, 'POST', `/revalidation/${mappedSite}`, {})).status).toBe(403);
    expect((await adminReq(writer, 'GET', '/revalidation/logs')).status).toBe(403);
    const bad = await adminReq(admin, 'POST', `/revalidation/${mappedSite}`, { tags: ['Not A Tag'] });
    expect(bad.status).toBe(400);
    const missing = '00000000-0000-4000-8000-000000000000';
    expect((await adminReq(admin, 'POST', `/revalidation/${missing}`, {})).status).toBe(404);
    await db.update(sites).set({ isActive: false }).where(eq(sites.id, otherSite));
    expect((await adminReq(admin, 'POST', `/revalidation/${otherSite}`, {})).status).toBe(400);
  });

  it('keeps the newest logs first', async () => {
    const all = await db.select().from(revalidationLogs).where(eq(revalidationLogs.siteId, mappedSite));
    const res = await (
      await adminReq(admin, 'GET', `/revalidation/logs?siteId=${mappedSite}&limit=2`)
    ).json();
    expect(res.meta.total).toBe(all.length);
    expect(res.data).toHaveLength(2);
    expect(new Date(res.data[0].createdAt) >= new Date(res.data[1].createdAt)).toBe(true);
  });
});

// A main service is listed on a site through its own SERVICE_CATEGORY mapping, even with none of
// its services there, so editing or unpublishing it must still refresh that site.
describe('revalidation: main service on a site without its services', () => {
  let writer: string;
  let categoryId: string;
  let siteId: string;

  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
    const [site] = await db.select({ id: sites.id }).from(sites).where(eq(sites.slug, 'portfolio-3'));
    siteId = site!.id;
    const res = await adminReq(writer, 'POST', '/service-categories', {
      slug: 'qa-reval-category',
      name: 'QA Reval Category',
      tagline: 'A tagline.',
      description: 'Block text.',
      cardDescription: 'Home card text.',
      tags: ['One'],
      icon: 'LuMessageCircle',
      color: '#5b3df5',
      imageUrl: 'https://cdn.example.com/agents.png',
    });
    expect(res.status).toBe(201);
    categoryId = (await res.json()).data.id;
  });

  afterAll(async () => {
    await adminReq(writer, 'DELETE', `/service-categories/${categoryId}`);
  });

  it('includes the sites the category itself is mapped to', async () => {
    expect((await Revalidation.collectCategory(categoryId)).siteIds).not.toContain(siteId);
    const put = await adminReq(writer, 'PUT', `/service-categories/${categoryId}/sites`, {
      siteIds: [siteId],
    });
    expect(put.status).toBe(200);
    expect((await Revalidation.collectCategory(categoryId)).siteIds).toEqual([siteId]);
  });
});

// A redirect must not carry the secret (x-revalidation-secret survives a cross-origin redirect)
describe('revalidation: a redirecting website', () => {
  const target = receiver();
  let redirector: Server;
  let siteId: string;
  let admin: string;

  beforeAll(async () => {
    await target.start();
    redirector = createServer((_req, res) => res.writeHead(307, { Location: target.url() }).end());
    await new Promise<void>((ok) => redirector.listen(0, '127.0.0.1', ok));
    const url = `http://127.0.0.1:${(redirector.address() as AddressInfo).port}/api/revalidate`;
    admin = await loginAs('admin@exprovia.test');
    const [row] = await db
      .insert(sites)
      .values(mkSite('qa-reval-redirect', url, 'secret-redirect'))
      .returning({ id: sites.id });
    siteId = row!.id;
  });

  afterAll(async () => {
    await db.delete(sites).where(eq(sites.id, siteId));
    await new Promise<void>((ok) => redirector.close(() => ok()));
    await target.stop();
  });

  it('is not followed: the secret never reaches the other host, and the log says why', async () => {
    const res = await adminReq(admin, 'POST', `/revalidation/${siteId}`, { tags: ['services'] });
    const [result] = (await res.json()).data;
    expect(result).toMatchObject({ ok: false, statusCode: 307 });
    expect(result.error).toContain('redirected, not followed');
    expect(target.calls).toEqual([]);
  });
});
