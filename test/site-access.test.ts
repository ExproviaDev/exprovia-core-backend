import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '../src/config/db';
import { contentSiteMappings as m, serviceCategories, services, sites } from '../src/db/schema';
import { KEY_MAIN, KEY_P1, adminReq, categoryId, loginAs, publicGet } from './helpers';

// Seed: every main service on every website, featured. Main shows every service; portfolio-1 only
// custom-software (main service ai-web-product).
const body = async (path: string, key: string) => (await publicGet(path, key)).json();
const slugs = (rows: { slug: string }[]) => rows.map((r) => r.slug);

describe('which websites show a main service, its order and featured flag', () => {
  let writer: string;
  let leads: string;
  let mainId: string;
  let p1Id: string;
  let allIds: string[];
  let webId: string;
  let svcId: string;

  /** portfolio-1's own row of ai-web-product (Mappings → Main services) */
  const p1Row = async () => {
    const list = await (
      await adminReq(writer, 'GET', `/mappings?siteId=${p1Id}&entityType=SERVICE_CATEGORY&limit=100`)
    ).json();
    return list.data.find((r: { entityId: string }) => r.entityId === webId) as
      { id: string; isFeatured: boolean } | undefined;
  };

  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
    leads = await loginAs('leads@exprovia.test');
    const all = await db.select({ id: sites.id, slug: sites.slug }).from(sites);
    allIds = all.map((s) => s.id);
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
    // back to the seed: on every website, featured; the service on main and portfolio-1
    await adminReq(writer, 'PUT', `/service-categories/${webId}/sites`, { siteIds: allIds });
    await db
      .update(m)
      .set({ isFeatured: true })
      .where(and(eq(m.entityType, 'SERVICE_CATEGORY'), eq(m.entityId, webId)));
    await adminReq(writer, 'PUT', `/services/${svcId}/sites`, { siteIds: [mainId, p1Id] });
  });

  it('a main service on a website shows there, featured on the home page', async () => {
    const list = await body('/service-categories', KEY_P1);
    expect(slugs(list.data)).toEqual(['ai-web-product']);
    expect(list.data[0].isFeatured).toBe(true);
    expect(slugs((await body('/service-categories?featured=true', KEY_P1)).data)).toEqual(['ai-web-product']);
    const one = await body('/service-categories/ai-web-product', KEY_P1);
    expect(one.data.color).toMatch(/^#[0-9A-F]{6}$/);
    expect(slugs(one.data.services)).toEqual(['custom-software']);

    const admin = await (await adminReq(writer, 'GET', '/service-categories')).json();
    expect([...admin.data.find((c: { id: string }) => c.id === webId).siteIds].sort()).toEqual(
      [...allIds].sort(),
    );
  });

  it('not featured: off the home page, still in the menu and on its pages', async () => {
    await body('/service-categories?featured=true', KEY_P1); // cached: the change must clear it
    const row = (await p1Row())!;
    expect((await adminReq(writer, 'PATCH', `/mappings/${row.id}`, { isFeatured: false })).status).toBe(200);

    expect((await body('/service-categories?featured=true', KEY_P1)).data).toEqual([]);
    const list = await body('/service-categories', KEY_P1);
    expect(slugs(list.data)).toEqual(['ai-web-product']);
    expect(list.data[0].isFeatured).toBe(false);
    expect(slugs((await body('/service-categories/menu', KEY_P1)).data)).toEqual(['ai-web-product']);
    expect((await publicGet('/services/custom-software', KEY_P1)).status).toBe(200);
    // main keeps its own flag
    expect(slugs((await body('/service-categories?featured=true', KEY_MAIN)).data)).toContain(
      'ai-web-product',
    );

    await adminReq(writer, 'PATCH', `/mappings/${row.id}`, { isFeatured: true });
  });

  it('taken off portfolio-1: it and its services are hidden there and answer 403', async () => {
    await body('/service-categories/menu', KEY_P1); // cached
    const others = allIds.filter((id) => id !== p1Id);
    const res = await adminReq(writer, 'PUT', `/service-categories/${webId}/sites`, { siteIds: others });
    expect(res.status).toBe(200);

    expect((await body('/service-categories', KEY_P1)).data).toEqual([]);
    expect((await body('/service-categories/menu', KEY_P1)).data).toEqual([]);
    expect(slugs((await body('/services', KEY_P1)).data)).not.toContain('custom-software');
    for (const path of ['/services/custom-software', '/service-categories/ai-web-product']) {
      const r = await publicGet(path, KEY_P1);
      expect(r.status, path).toBe(403);
      expect((await r.json()).error.code).toBe('NOT_ON_THIS_SITE');
    }
    expect((await publicGet('/services/custom-software', KEY_MAIN)).status).toBe(200);

    const svcSites = await (await adminReq(writer, 'GET', `/services/${svcId}/sites`)).json();
    expect(svcSites.data.categorySiteIds).not.toContain(p1Id);
    // the service keeps its own row, so it comes back with its main service
    expect(svcSites.data.siteIds).toContain(p1Id);
  });

  it('added back: shown again, at the end of the list and not featured', async () => {
    await adminReq(writer, 'PUT', `/service-categories/${webId}/sites`, { siteIds: allIds });
    const list = await body('/service-categories', KEY_P1);
    expect(slugs(list.data)).toEqual(['ai-web-product']);
    expect(list.data[0].isFeatured).toBe(false);
    expect((await publicGet('/services/custom-software', KEY_P1)).status).toBe(200);
    const row = (await p1Row())!;
    await adminReq(writer, 'PATCH', `/mappings/${row.id}`, { isFeatured: true });
  });

  it('order: Mappings changes one website, Main services sets every website', async () => {
    const order = async (key: string) => slugs((await body('/service-categories/menu', key)).data);
    const before = await order(KEY_MAIN);
    expect(before.length).toBeGreaterThan(1);
    const ids = (await (await adminReq(writer, 'GET', '/service-categories')).json()).data.map(
      (c: { id: string; slug: string }) => c,
    ) as { id: string; slug: string }[];
    const idOf = (slug: string) => ids.find((c) => c.slug === slug)!.id;

    // reverse main's main services only
    const reversed = [...before].reverse();
    const r = await adminReq(writer, 'PUT', '/mappings/reorder', {
      siteId: mainId,
      entityType: 'SERVICE_CATEGORY',
      entityIds: reversed.map(idOf),
    });
    expect(r.status).toBe(200);
    expect(await order(KEY_MAIN)).toEqual(reversed);

    // Main services → reorder (the same order as now) puts every website back in that order
    expect(
      (await adminReq(writer, 'PUT', '/service-categories/reorder', { ids: ids.map((c) => c.id) })).status,
    ).toBe(200);
    expect(await order(KEY_MAIN)).toEqual(before);
  });

  it('a service limited to main: portfolio-1 gets 403, main keeps its place in the list', async () => {
    const before = slugs((await body('/services', KEY_MAIN)).data);
    const res = await adminReq(writer, 'PUT', `/services/${svcId}/sites`, { siteIds: [mainId] });
    expect((await res.json()).data.siteIds).toEqual([mainId]);
    expect((await publicGet('/services/custom-software', KEY_P1)).status).toBe(403);
    expect((await body('/service-categories', KEY_P1)).data).toEqual([]);
    expect(slugs((await body('/services', KEY_MAIN)).data)).toEqual(before);

    await adminReq(writer, 'PUT', `/services/${svcId}/sites`, { siteIds: [mainId, p1Id] });
    expect((await publicGet('/services/custom-software', KEY_P1)).status).toBe(200);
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
      icon: 'LuCode',
      color: '#123456',
      imageUrl: 'https://example.com/a.png',
    });
    expect(created.status).toBe(201);
    const id = (await created.json()).data.id as string;
    await adminReq(writer, 'PUT', `/service-categories/${id}/sites`, { siteIds: [p1Id] });
    expect((await adminReq(writer, 'DELETE', `/service-categories/${id}`)).status).toBe(200);
    expect(await db.select().from(m).where(eq(m.entityId, id))).toEqual([]);
    await db.delete(serviceCategories).where(eq(serviceCategories.id, id));
  });
});
