import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, inArray, like } from 'drizzle-orm';
import { db } from '../src/config/db';
import {
  contentSiteMappings as m,
  SERVICE_CATEGORY_FEATURED_LIMIT,
  serviceCategories,
  sites,
  type EntityType,
} from '../src/db/schema';
import { entityTable } from '../src/services/entity.service';
import { adminReq, loginAs } from './helpers';

/*
 * Only live content holds a Featured or home page place. A draft (or archived) item cannot be switched on,
 * taking one offline switches it off on every website, and an old draft row never counts toward a limit.
 */

type Case = { type: EntityType; offline: (id: string) => [string, string, unknown?] };
const CASES: Case[] = [
  { type: 'SERVICE', offline: (id) => ['POST', `/services/${id}/unpublish`] },
  { type: 'SERVICE_CATEGORY', offline: (id) => ['PATCH', `/service-categories/${id}`, { status: 'draft' }] },
  { type: 'CASE_STUDY', offline: (id) => ['POST', `/case-studies/${id}/unpublish`] },
  { type: 'SOLUTION_GROUP', offline: (id) => ['POST', `/solution-groups/${id}/unpublish`] },
  { type: 'SOLUTION', offline: (id) => ['POST', `/solutions/${id}/unpublish`] },
  { type: 'INSIGHT', offline: (id) => ['POST', `/insights/${id}/unpublish`] },
  { type: 'WORK', offline: (id) => ['POST', `/work/${id}/archive`] },
  { type: 'REVIEW', offline: (id) => ['POST', `/reviews/${id}/unpublish`] },
];

describe('featured: only live content', () => {
  let writer = '';
  let siteId = '';
  let otherSiteId = '';
  /**
   * every mapping row, put back as it was afterwards: taking an item offline switches it off on every
   * website, the seed's too
   */
  let savedRows: (typeof m.$inferSelect)[] = [];
  /** the seed has no Work item: one for this test, deleted afterwards */
  let workId = '';
  let workCategoryId = '';
  /** each picked item's status, put back afterwards */
  const savedStatus: { type: EntityType; id: string; status: string }[] = [];

  const setStatus = async (type: EntityType, id: string, status: 'draft' | 'published' | 'archived') => {
    const t = entityTable(type);
    await db
      .update(t.table)
      .set({ status } as never)
      .where(eq(t.id, id));
  };
  const rowFor = async (site: string, type: EntityType, entityId: string) => {
    const [row] = await db
      .select()
      .from(m)
      .where(and(eq(m.siteId, site), eq(m.entityType, type), eq(m.entityId, entityId)));
    return row;
  };
  const attach = (site: string, type: EntityType, entityId: string, on: boolean) =>
    adminReq(writer, 'POST', '/mappings', {
      siteId: site,
      entityType: type,
      entityId,
      isFeatured: on,
      ...(type === 'INSIGHT' ? { isOnHome: on } : {}),
    });

  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
    const two = await db
      .select({ id: sites.id, slug: sites.slug })
      .from(sites)
      .where(inArray(sites.slug, ['portfolio-5', 'portfolio-3']));
    siteId = two.find((s) => s.slug === 'portfolio-5')!.id;
    otherSiteId = two.find((s) => s.slug === 'portfolio-3')!.id;
    savedRows = await db.select().from(m);
    const cat = await adminReq(writer, 'POST', '/work-categories', {
      slug: 'qa-live-work-cat',
      name: 'QA live',
    });
    workCategoryId = (await cat.json()).data.id;
    const work = await adminReq(writer, 'POST', '/work', {
      name: 'QA Live Client',
      slug: 'qa-live-work',
      categoryId: workCategoryId,
      summary: 'A Work item for the featured test.',
    });
    workId = (await work.json()).data.id;
  });

  afterAll(async () => {
    await adminReq(writer, 'DELETE', `/work/${workId}`);
    await adminReq(writer, 'DELETE', `/work-categories/${workCategoryId}`);
    await db.delete(m);
    if (savedRows.length) await db.insert(m).values(savedRows);
    for (const s of savedStatus) await setStatus(s.type, s.id, s.status as 'draft');
    await db.delete(serviceCategories).where(like(serviceCategories.slug, 'qa-live-%'));
  });

  for (const { type, offline } of CASES) {
    it(`${type}: taking it offline switches it off on every website; a draft cannot be switched on`, async () => {
      const t = entityTable(type);
      const [item] = await db
        .select({ id: t.id, status: t.status })
        .from(t.table)
        .where(type === 'WORK' ? eq(t.id, workId) : undefined)
        .limit(1);
      expect(item, `the seed has a ${type}`).toBeTruthy();
      const id = item!.id as string;
      savedStatus.push({ type, id, status: item!.status as string });
      await setStatus(type, id, 'published');
      // room on both websites: nothing else of this type switched on
      await db
        .update(m)
        .set({ isFeatured: false, isOnHome: false })
        .where(and(inArray(m.siteId, [siteId, otherSiteId]), eq(m.entityType, type)));

      // live: it can be switched on, on both websites
      expect((await attach(siteId, type, id, true)).status).toBe(201);
      expect((await attach(otherSiteId, type, id, true)).status).toBe(201);
      expect((await rowFor(siteId, type, id))!.isFeatured).toBe(true);

      // offline: switched off everywhere, in the same request
      const [method, path, body] = offline(id);
      expect((await adminReq(writer, method, path, body)).status).toBe(200);
      for (const site of [siteId, otherSiteId]) {
        const row = await rowFor(site, type, id);
        expect(row).toMatchObject({ isFeatured: false, isOnHome: false });
      }
      // the Mappings list says it is offline
      const list = await (
        await adminReq(writer, 'GET', `/mappings?siteId=${siteId}&entityType=${type}&limit=100`)
      ).json();
      const listed = list.data.find((x: { entityId: string }) => x.entityId === id);
      expect(listed.entity.status).toBe(type === 'WORK' ? 'archived' : 'draft');

      // a draft cannot be switched on: 400 on the switch, by PATCH or by attach
      const row = await rowFor(siteId, type, id);
      const patch = await adminReq(writer, 'PATCH', `/mappings/${row!.id}`, { isFeatured: true });
      expect(patch.status).toBe(400);
      const err = (await patch.json()).error;
      expect(err.message).toMatch(/^Put it live first/);
      expect(err.details).toEqual([expect.objectContaining({ path: 'isFeatured' })]);
      expect((await attach(siteId, type, id, true)).status).toBe(400);
      // switching it off, or changing the order, still works on a draft
      expect((await adminReq(writer, 'PATCH', `/mappings/${row!.id}`, { isFeatured: false })).status).toBe(
        200,
      );
      expect((await adminReq(writer, 'PATCH', `/mappings/${row!.id}`, { displayOrder: 3 })).status).toBe(200);
    });
  }

  it('an old draft row that is still featured does not count toward the limit', async () => {
    // the seed features all 6 main services on every website: one of them goes draft with its flag still on
    // (data from before this rule), and a 7th live one may then be featured
    const featured = await db
      .select({ entityId: m.entityId })
      .from(m)
      .where(and(eq(m.siteId, siteId), eq(m.entityType, 'SERVICE_CATEGORY')));
    const ids = featured.map((f) => f.entityId).slice(0, SERVICE_CATEGORY_FEATURED_LIMIT);
    for (const id of ids) {
      const [c] = await db
        .select({ status: serviceCategories.status })
        .from(serviceCategories)
        .where(eq(serviceCategories.id, id));
      if (!savedStatus.some((s) => s.id === id))
        savedStatus.push({ type: 'SERVICE_CATEGORY', id, status: c!.status });
      await setStatus('SERVICE_CATEGORY', id, 'published');
    }
    await db
      .update(m)
      .set({ isFeatured: true })
      .where(and(eq(m.siteId, siteId), eq(m.entityType, 'SERVICE_CATEGORY'), inArray(m.entityId, ids)));
    const [extra] = await db
      .insert(serviceCategories)
      .values({
        slug: 'qa-live-7',
        name: 'QA live 7',
        tagline: 't',
        description: 'd',
        cardDescription: 'c',
        icon: 'LuSparkles',
        color: '#5B3DF5',
        position: 300,
        status: 'published',
      })
      .returning({ id: serviceCategories.id });

    // 6 live featured: the 7th is one too many
    const over = await attach(siteId, 'SERVICE_CATEGORY', extra!.id, true);
    expect(over.status).toBe(400);
    expect((await over.json()).error.code).toBe('FEATURED_LIMIT');

    // one of them is a draft now, its flag left on: it no longer holds the place
    await setStatus('SERVICE_CATEGORY', ids[0]!, 'draft');
    expect((await attach(siteId, 'SERVICE_CATEGORY', extra!.id, true)).status).toBe(201);
    await db.delete(m).where(and(eq(m.entityType, 'SERVICE_CATEGORY'), eq(m.entityId, extra!.id)));
  });
});
