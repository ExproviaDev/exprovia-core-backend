import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '../src/config/db';
import { contentSiteMappings as m, serviceCategories, services, sites } from '../src/db/schema';
import { KEY_MAIN, KEY_P1, adminReq, categoryId, loginAs, publicGet } from './helpers';

// Seed: main shows every service; portfolio-1 shows only custom-software (main service ai-web-product)
const body = async (path: string, key: string) => (await publicGet(path, key)).json();
const slugs = (rows: { slug: string }[]) => rows.map((r) => r.slug);

describe('which websites show a main service and its services', () => {
  let writer: string;
  let leads: string;
  let mainId: string;
  let p1Id: string;
  let webId: string;
  let svcId: string;

  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
    leads = await loginAs('leads@exprovia.test');
    const all = await db.select({ id: sites.id, slug: sites.slug }).from(sites);
    mainId = all.find((s) => s.slug === 'exprovia-main')!.id;
    p1Id = all.find((s) => s.slug === 'portfolio-1')!.id;
    webId = await categoryId('ai-web-product');
    const [svc] = await db
      .select({ id: services.id })
      .from(services)
      .where(eq(services.slug, 'custom-software'));
    svcId = svc!.id;
  });

  afterAll(async () => {
    // back to the seed: main service on every site, the service on both sites
    await db.delete(m).where(and(eq(m.entityType, 'SERVICE_CATEGORY'), eq(m.entityId, webId)));
    await adminReq(writer, 'PUT', `/services/${svcId}/sites`, { siteIds: [mainId, p1Id] });
  });

  it('no site picked: every site that shows its services shows the main service', async () => {
    const list = await (await adminReq(writer, 'GET', '/service-categories')).json();
    expect(list.data.find((c: { id: string }) => c.id === webId).siteIds).toEqual([]);
    expect(slugs((await body('/service-categories', KEY_P1)).data)).toEqual(['ai-web-product']);
    const one = await body('/service-categories/ai-web-product', KEY_P1);
    expect(one.data.color).toMatch(/^#[0-9A-F]{6}$/);
    expect(slugs(one.data.services)).toEqual(['custom-software']);
  });

  it('limited to main: portfolio-1 loses it and its services, and gets 403', async () => {
    // fill portfolio-1's cache first: the change must clear it
    await body('/service-categories/menu', KEY_P1);
    await body('/services', KEY_P1);
    const res = await adminReq(writer, 'PUT', `/service-categories/${webId}/sites`, { siteIds: [mainId] });
    expect(res.status).toBe(200);
    expect((await res.json()).data.siteIds).toEqual([mainId]);

    expect((await body('/service-categories', KEY_P1)).data).toEqual([]);
    expect((await body('/service-categories/menu', KEY_P1)).data).toEqual([]);
    expect(slugs((await body('/services', KEY_P1)).data)).not.toContain('custom-software');
    for (const path of ['/services/custom-software', '/service-categories/ai-web-product']) {
      const r = await publicGet(path, KEY_P1);
      expect(r.status, path).toBe(403);
      expect((await r.json()).error.code).toBe('NOT_ON_THIS_SITE');
    }

    // main still has all of it
    expect(slugs((await body('/service-categories', KEY_MAIN)).data)).toContain('ai-web-product');
    const one = await body('/service-categories/ai-web-product', KEY_MAIN);
    expect(slugs(one.data.services)).toContain('custom-software');
    expect((await publicGet('/services/custom-software', KEY_MAIN)).status).toBe(200);

    const admin = await (await adminReq(writer, 'GET', `/service-categories/${webId}`)).json();
    expect(admin.data.siteIds).toEqual([mainId]);
    const svcSites = await (await adminReq(writer, 'GET', `/services/${svcId}/sites`)).json();
    expect(svcSites.data.categorySiteIds).toEqual([mainId]);
    // the service keeps its own mapping, so it comes back when the main service does
    expect(svcSites.data.siteIds).toContain(p1Id);
  });

  it('back to every site: portfolio-1 shows it again', async () => {
    await adminReq(writer, 'PUT', `/service-categories/${webId}/sites`, { siteIds: [] });
    expect(slugs((await body('/service-categories', KEY_P1)).data)).toEqual(['ai-web-product']);
    expect((await publicGet('/services/custom-software', KEY_P1)).status).toBe(200);
  });

  it('a service limited to main: portfolio-1 gets 403, main keeps its place in the list', async () => {
    const before = slugs((await body('/services', KEY_MAIN)).data);
    const res = await adminReq(writer, 'PUT', `/services/${svcId}/sites`, { siteIds: [mainId] });
    expect((await res.json()).data.siteIds).toEqual([mainId]);
    const r = await publicGet('/services/custom-software', KEY_P1);
    expect(r.status).toBe(403);
    expect((await body('/service-categories', KEY_P1)).data).toEqual([]);
    expect(slugs((await body('/services', KEY_MAIN)).data)).toEqual(before);

    // added back: at the end of portfolio-1's list
    await adminReq(writer, 'PUT', `/services/${svcId}/sites`, { siteIds: [mainId, p1Id] });
    expect((await publicGet('/services/custom-software', KEY_P1)).status).toBe(200);
  });

  it('the Mappings page does the same, and the other websites refresh too', async () => {
    expect(slugs((await body('/service-categories', KEY_P1)).data)).toEqual(['ai-web-product']); // cached
    const add = await adminReq(writer, 'POST', '/mappings/bulk', {
      siteId: mainId,
      entityType: 'SERVICE_CATEGORY',
      entityIds: [webId],
    });
    expect(add.status).toBe(201);
    expect((await body('/service-categories', KEY_P1)).data).toEqual([]);
    expect((await publicGet('/services/custom-software', KEY_P1)).status).toBe(403);

    const list = await (
      await adminReq(writer, 'GET', `/mappings?siteId=${mainId}&entityType=SERVICE_CATEGORY`)
    ).json();
    expect(list.data.map((r: { entity: { slug: string } }) => r.entity.slug)).toEqual(['ai-web-product']);
    expect((await adminReq(writer, 'DELETE', `/mappings/${list.data[0].id}`)).status).toBe(200);
    // no website left: every website again
    expect(slugs((await body('/service-categories', KEY_P1)).data)).toEqual(['ai-web-product']);
  });

  it('unknown slug stays 404, unknown site 400, a lead manager 403', async () => {
    expect((await publicGet('/services/no-such-service', KEY_P1)).status).toBe(404);
    expect((await publicGet('/service-categories/no-such-thing', KEY_P1)).status).toBe(404);
    const ghost = '00000000-0000-4000-8000-000000000000';
    const bad = await adminReq(writer, 'PUT', `/service-categories/${webId}/sites`, { siteIds: [ghost] });
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.details.missing).toEqual([ghost]);
    expect(
      (await adminReq(writer, 'PUT', `/services/${svcId}/sites`, { siteIds: [mainId, mainId] })).status,
    ).toBe(400);
    expect(
      (await adminReq(writer, 'PUT', `/service-categories/${ghost}/sites`, { siteIds: [] })).status,
    ).toBe(404);
    expect((await adminReq(leads, 'PUT', `/services/${svcId}/sites`, { siteIds: [] })).status).toBe(403);
  });

  it('deleting a main service removes its site rows too', async () => {
    const created = await adminReq(writer, 'POST', '/service-categories', {
      name: 'Site access test',
      slug: 'site-access-test',
      tagline: 'Test',
      description: 'Test main service.',
      cardDescription: 'Test main service.',
      tags: [],
      icon: 'code',
      color: '#123456',
      imageUrl: 'https://example.com/a.png',
    });
    expect(created.status).toBe(201);
    const id = (await created.json()).data.id as string;
    await adminReq(writer, 'PUT', `/service-categories/${id}/sites`, { siteIds: [p1Id] });
    expect((await adminReq(writer, 'DELETE', `/service-categories/${id}`)).status).toBe(200);
    const left = await db.select().from(m).where(eq(m.entityId, id));
    expect(left).toEqual([]);
    await db.delete(serviceCategories).where(eq(serviceCategories.id, id));
  });
});
