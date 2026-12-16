import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { and, asc, eq, inArray, like } from 'drizzle-orm';
import { db } from '../src/config/db';
import { contentSiteMappings as m, services, sites } from '../src/db/schema';
import { ALL_TAGS, SERVICE_LIST_TAGS } from '../src/services/revalidation.service';
import { adminReq, loginAs, serviceValues } from './helpers';

/** A stand-in website that records the tags of every revalidate call */
function receiver() {
  const calls: string[][] = [];
  const server: Server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      calls.push(JSON.parse(body).tags);
      res.writeHead(200).end('{}');
    });
  });
  return {
    calls,
    url: () => `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/revalidate`,
    start: () => new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok)),
    stop: () => new Promise<void>((ok) => server.close(() => ok())),
  };
}

/** dispatch() is fire-and-forget: wait for the next call to arrive */
async function nextCall(calls: string[][], ms = 3000) {
  const end = Date.now() + ms;
  while (!calls.length && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
  return calls.shift();
}

const MISSING = '00000000-0000-4000-8000-000000000000';

describe('mappings', () => {
  const web = receiver();
  let writer: string;
  let leads: string;
  let siteId: string;
  let ids: string[]; // 4 test services: qa-map-0 … qa-map-3

  const order = async () =>
    (
      await db
        .select({ entityId: m.entityId, displayOrder: m.displayOrder })
        .from(m)
        .where(and(eq(m.siteId, siteId), eq(m.entityType, 'SERVICE')))
        .orderBy(asc(m.displayOrder))
    ).map((r) => [ids.indexOf(r.entityId), r.displayOrder]);

  beforeAll(async () => {
    await web.start();
    writer = await loginAs('writer@exprovia.test');
    leads = await loginAs('leads@exprovia.test');
    const [site] = await db
      .insert(sites)
      .values({
        name: 'QA mappings',
        slug: 'qa-mappings',
        apiKeyHash: 'hash-qa-mappings'.padEnd(64, '0'),
        apiKeyPrefix: 'qa_test',
        revalidationUrl: web.url(),
        revalidationSecret: 'secret-qa-mappings',
      })
      .returning({ id: sites.id });
    siteId = site!.id;
    const rows = await db
      .insert(services)
      .values(
        await Promise.all(
          [0, 1, 2, 3].map((i) =>
            serviceValues({
              slug: `qa-map-${i}`,
              title: `QA Map ${i}`,
              shortDescription: 'Mapping test service',
            }),
          ),
        ),
      )
      .returning({ id: services.id, slug: services.slug });
    ids = rows.sort((a, b) => a.slug.localeCompare(b.slug)).map((r) => r.id);
  });

  afterAll(async () => {
    await db.delete(sites).where(eq(sites.id, siteId)); // mappings + logs cascade
    await db.delete(services).where(like(services.slug, 'qa-map-%'));
    await web.stop();
  });

  it('attaches one service and refreshes its pages on that site', async () => {
    const res = await adminReq(writer, 'POST', '/mappings', {
      siteId,
      entityType: 'SERVICE',
      entityId: ids[0],
      displayOrder: 5,
    });
    expect(res.status).toBe(201);
    expect((await res.json()).data).toMatchObject({ entityId: ids[0], displayOrder: 5, isFeatured: false });
    expect(await nextCall(web.calls)).toEqual([...SERVICE_LIST_TAGS, 'service-page:qa-map-0']);
  });

  it('attaching again updates instead of failing, and keeps fields not sent', async () => {
    const res = await adminReq(writer, 'POST', '/mappings', {
      siteId,
      entityType: 'SERVICE',
      entityId: ids[0],
      isFeatured: true,
    });
    expect(res.status).toBe(201);
    expect((await res.json()).data).toMatchObject({ displayOrder: 5, isFeatured: true });
    const rows = await db.select().from(m).where(eq(m.siteId, siteId));
    expect(rows).toHaveLength(1);
    await nextCall(web.calls);
  });

  it('refuses an id that is not content of that type, or an unknown site', async () => {
    const bad = await adminReq(writer, 'POST', '/mappings', {
      siteId,
      entityType: 'CASE_STUDY',
      entityId: ids[1],
    });
    expect(bad.status).toBe(400);
    const noSite = await adminReq(writer, 'POST', '/mappings', {
      siteId: MISSING,
      entityType: 'SERVICE',
      entityId: ids[1],
    });
    expect(noSite.status).toBe(404);
  });

  it('bulk is all or nothing: one unknown id saves nothing', async () => {
    const res = await adminReq(writer, 'POST', '/mappings/bulk', {
      siteId,
      entityType: 'SERVICE',
      entityIds: [ids[1], MISSING],
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error.details.missing).toEqual([MISSING]);
    expect(await order()).toEqual([[0, 5]]);
  });

  it('bulk adds the rest at the end, skips what is attached, and refreshes every tag of the site', async () => {
    const res = await adminReq(writer, 'POST', '/mappings/bulk', {
      siteId,
      entityType: 'SERVICE',
      entityIds: [ids[0], ids[1], ids[2], ids[3]],
    });
    expect(res.status).toBe(201);
    expect((await res.json()).data).toEqual({ requested: 4, attached: 3, skipped: 1 });
    expect(await order()).toEqual([
      [0, 5],
      [1, 6],
      [2, 7],
      [3, 8],
    ]);
    expect(await nextCall(web.calls)).toEqual(ALL_TAGS);

    // nothing new → no refresh
    const again = await adminReq(writer, 'POST', '/mappings/bulk', {
      siteId,
      entityType: 'SERVICE',
      entityIds: [ids[1]],
    });
    expect((await again.json()).data).toMatchObject({ attached: 0, skipped: 1 });
    await new Promise((r) => setTimeout(r, 150));
    expect(web.calls).toHaveLength(0);
  });

  it('rejects repeated ids', async () => {
    const res = await adminReq(writer, 'PUT', '/mappings/reorder', {
      siteId,
      entityType: 'SERVICE',
      entityIds: [ids[0], ids[0]],
    });
    expect(res.status).toBe(400);
  });

  it('reorder sets 1, 2, 3 … in the given order', async () => {
    const res = await adminReq(writer, 'PUT', '/mappings/reorder', {
      siteId,
      entityType: 'SERVICE',
      entityIds: [ids[3], ids[1], ids[0], ids[2]],
    });
    expect(res.status).toBe(200);
    expect(await order()).toEqual([
      [3, 1],
      [1, 2],
      [0, 3],
      [2, 4],
    ]);
    expect(await nextCall(web.calls)).toEqual(SERVICE_LIST_TAGS);
  });

  it('reorder with an id not attached to this site changes nothing', async () => {
    const before = await order();
    const res = await adminReq(writer, 'PUT', '/mappings/reorder', {
      siteId,
      entityType: 'SERVICE',
      entityIds: [ids[0], MISSING],
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error.details.missing).toEqual([MISSING]);
    expect(await order()).toEqual(before);
  });

  it('lists in display order with each entity title and slug', async () => {
    const res = await adminReq(writer, 'GET', `/mappings?siteId=${siteId}&entityType=SERVICE&limit=100`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.meta.total).toBe(4);
    expect(body.data.map((r: { entity: { slug: string } }) => r.entity.slug)).toEqual([
      'qa-map-3',
      'qa-map-1',
      'qa-map-0',
      'qa-map-2',
    ]);
    expect(body.data[0].entity.title).toBe('QA Map 3');
    expect((await adminReq(writer, 'GET', `/mappings?siteId=${siteId}&limit=101`)).status).toBe(400);
  });

  it('patch and detach work by mapping id and refresh that page', async () => {
    const [row] = await db
      .select({ id: m.id })
      .from(m)
      .where(and(eq(m.siteId, siteId), eq(m.entityId, ids[2]!)));
    const patched = await adminReq(writer, 'PATCH', `/mappings/${row!.id}`, { isFeatured: true });
    expect(patched.status).toBe(200);
    expect((await patched.json()).data.isFeatured).toBe(true);
    expect(await nextCall(web.calls)).toEqual([...SERVICE_LIST_TAGS, 'service-page:qa-map-2']);

    expect((await adminReq(writer, 'PATCH', `/mappings/${row!.id}`, {})).status).toBe(400);
    expect((await adminReq(writer, 'DELETE', `/mappings/${row!.id}`)).status).toBe(200);
    expect(await nextCall(web.calls)).toEqual([...SERVICE_LIST_TAGS, 'service-page:qa-map-2']);
    expect((await adminReq(writer, 'DELETE', `/mappings/${row!.id}`)).status).toBe(404);
    // the service itself is still there
    expect(
      await db
        .select()
        .from(services)
        .where(inArray(services.id, [ids[2]!])),
    ).toHaveLength(1);
  });

  it('is closed to lead managers', async () => {
    expect((await adminReq(leads, 'GET', `/mappings?siteId=${siteId}`)).status).toBe(403);
    expect(
      (
        await adminReq(leads, 'PUT', '/mappings/reorder', {
          siteId,
          entityType: 'SERVICE',
          entityIds: [ids[0]],
        })
      ).status,
    ).toBe(403);
  });
});

describe('mappings list: Work items', () => {
  let writer: string;
  let categoryId: string;
  let workId: string;

  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
    const cat = await adminReq(writer, 'POST', '/work-categories', {
      slug: 'qa-map-work-cat',
      name: 'QA cat',
    });
    categoryId = (await cat.json()).data.id;
    const work = await adminReq(writer, 'POST', '/work', {
      name: 'QA Map Client',
      slug: 'qa-map-work',
      categoryId,
      summary: 'A Work item for the mappings list.',
    });
    workId = (await work.json()).data.id;
  });

  afterAll(async () => {
    await adminReq(writer, 'DELETE', `/work/${workId}`);
    await adminReq(writer, 'DELETE', `/work-categories/${categoryId}`);
  });

  it('shows the Work item title (its client) and slug', async () => {
    const [site] = await db.select({ id: sites.id }).from(sites).where(eq(sites.slug, 'portfolio-4'));
    const put = await adminReq(writer, 'PUT', `/work/${workId}/sites`, { siteIds: [site!.id] });
    expect(put.status).toBe(200);
    const res = await adminReq(writer, 'GET', `/mappings?siteId=${site!.id}&entityType=WORK&limit=100`);
    const { data } = await res.json();
    expect(data.find((r: { entityId: string }) => r.entityId === workId).entity).toEqual({
      title: 'QA Map Client',
      slug: 'qa-map-work',
      status: 'draft',
    });
  });
});
