import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, inArray, like } from 'drizzle-orm';
import { db } from '../src/config/db';
import { contentSiteMappings as m, services, sites } from '../src/db/schema';
import { adminReq, loginAs, serviceValues } from './helpers';

/*
 * Mappings a page at a time: ↑ / ↓ move an item on the server (POST /mappings/:id/move), so an item moves
 * across a page break too; meta.counts says how many live ones are switched on; ?entityIds= asks about a few.
 */

describe('mappings: pages, move, counts', () => {
  const PREFIX = 'qa-mp-';
  let writer = '';
  let siteId = '';
  let ids: string[] = []; // the services, in the order attached
  /** this website's own service rows, put back afterwards */
  let saved: (typeof m.$inferSelect)[] = [];

  const list = async (q = '') => {
    const res = await adminReq(writer, 'GET', `/mappings?siteId=${siteId}&entityType=SERVICE${q}`);
    expect(res.status).toBe(200);
    return res.json() as Promise<{
      data: { id: string; entityId: string; isFeatured: boolean }[];
      meta: { total: number; nextCursor: string | null; counts?: { featured: number; onHome: number } };
    }>;
  };
  const order = async () => (await list('&limit=100')).data.map((r) => r.entityId);
  const rowOf = async (entityId: string) =>
    (await list('&limit=100')).data.find((r) => r.entityId === entityId)!;
  const move = async (entityId: string, direction: 'up' | 'down') => {
    const res = await adminReq(writer, 'POST', `/mappings/${(await rowOf(entityId)).id}/move`, { direction });
    expect(res.status).toBe(200);
    return (await res.json()).data.moved as boolean;
  };

  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
    const [site] = await db.select({ id: sites.id }).from(sites).where(eq(sites.slug, 'portfolio-2'));
    siteId = site!.id;
    // this website shows only these services, so the order is all ours
    const others = await db
      .select()
      .from(m)
      .where(and(eq(m.siteId, siteId), eq(m.entityType, 'SERVICE')));
    saved = others;
    await db.delete(m).where(and(eq(m.siteId, siteId), eq(m.entityType, 'SERVICE')));
    const rows = await db
      .insert(services)
      .values(
        await Promise.all(
          [0, 1, 2, 3, 4].map((n) => serviceValues({ slug: `${PREFIX}${n}`, title: `QA move ${n}` })),
        ),
      )
      .returning({ id: services.id, slug: services.slug });
    ids = [0, 1, 2, 3, 4].map((n) => rows.find((r) => r.slug === `${PREFIX}${n}`)!.id);
    const res = await adminReq(writer, 'POST', '/mappings/bulk', {
      siteId,
      entityType: 'SERVICE',
      entityIds: ids,
    });
    expect(res.status).toBe(201);
  });
  afterAll(async () => {
    await db.delete(m).where(and(eq(m.siteId, siteId), eq(m.entityType, 'SERVICE')));
    await db.delete(m).where(and(eq(m.entityType, 'SERVICE'), inArray(m.entityId, ids)));
    if (saved.length) await db.insert(m).values(saved);
    await db.delete(services).where(like(services.slug, `${PREFIX}%`));
  });

  it('↓ on the last item of a page moves it to the top of the next page; ↑ brings it back', async () => {
    expect(await order()).toEqual(ids);
    const page1 = await list('&limit=2');
    expect(page1.data.map((r) => r.entityId)).toEqual([ids[0], ids[1]]);
    expect(await move(ids[1]!, 'down')).toBe(true);
    // the page is read again after a move (the dashboard does the same): its Next leads on from there
    const again = await list('&limit=2');
    expect(again.data.map((r) => r.entityId)).toEqual([ids[0], ids[2]]);
    const page2 = await list(`&limit=2&cursor=${again.meta.nextCursor}`);
    expect(page2.data[0]!.entityId).toBe(ids[1]);
    expect(await order()).toEqual([ids[0], ids[2], ids[1], ids[3], ids[4]]);
    expect(await move(ids[1]!, 'up')).toBe(true);
    expect(await order()).toEqual(ids);
  });

  it('the first cannot go up nor the last down: nothing changes', async () => {
    expect(await move(ids[0]!, 'up')).toBe(false);
    expect(await move(ids[4]!, 'down')).toBe(false);
    expect(await order()).toEqual(ids);
    const res = await adminReq(writer, 'POST', `/mappings/${(await rowOf(ids[0]!)).id}/move`, {
      direction: 'left',
    });
    expect(res.status).toBe(400);
    const missing = '00000000-0000-0000-0000-000000000000';
    expect((await adminReq(writer, 'POST', `/mappings/${missing}/move`, { direction: 'up' })).status).toBe(
      404,
    );
  });

  it('items that share an order number (added one by one) still move one place', async () => {
    await db
      .update(m)
      .set({ displayOrder: 0 })
      .where(and(eq(m.siteId, siteId), eq(m.entityType, 'SERVICE')));
    const before = await order(); // by id now
    expect(await move(before[0]!, 'down')).toBe(true);
    expect(await order()).toEqual([before[1], before[0], ...before.slice(2)]);
  });

  it('meta.counts: live switched-on items only; ?entityIds= asks about a few', async () => {
    const first = await rowOf(ids[0]!);
    await db.update(m).set({ isFeatured: true }).where(eq(m.id, first.id));
    // a draft with its flag still on (older data) is not counted
    await db.update(services).set({ status: 'draft' }).where(eq(services.id, ids[1]!));
    await db
      .update(m)
      .set({ isFeatured: true })
      .where(eq(m.id, (await rowOf(ids[1]!)).id));
    expect((await list()).meta.counts).toEqual({ featured: 1, onHome: 0 });

    const few = await list(`&entityIds=${ids[2]},${ids[4]},00000000-0000-0000-0000-000000000000`);
    expect(few.data.map((r) => r.entityId).sort()).toEqual([ids[2], ids[4]].sort());
    expect(few.meta.total).toBe(2);
    expect((await adminReq(writer, 'GET', `/mappings?siteId=${siteId}&entityIds=abc`)).status).toBe(400);
    // without a type there is no count
    const all = await (await adminReq(writer, 'GET', `/mappings?siteId=${siteId}`)).json();
    expect(all.meta.counts).toBeUndefined();
  });

  it('a lead manager cannot move', async () => {
    const leads = await loginAs('leads@exprovia.test');
    const row = await rowOf(ids[0]!);
    expect((await adminReq(leads, 'POST', `/mappings/${row.id}/move`, { direction: 'down' })).status).toBe(
      403,
    );
  });
});
