import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, inArray, like } from 'drizzle-orm';
import { db } from '../src/config/db';
import { contentSiteMappings as m, services, sites } from '../src/db/schema';
import { encodeCursor } from '../src/lib/cursor';
import { adminReq, loginAs, serviceValues } from './helpers';

/*
 * Every admin list is read a page at a time by cursor: meta { limit, total, nextCursor, prevCursor }.
 * Walking Next to the end, then Previous back to the start, gives every row once, in the list's order.
 */

type Meta = { limit: number; total: number; nextCursor: string | null; prevCursor: string | null };
type Page = { data: { id: string }[]; meta: Meta };

describe('admin lists: cursor pages', () => {
  let admin = '';
  let siteId = '';
  const get = async (path: string): Promise<Page> => {
    const res = await adminReq(admin, 'GET', path);
    expect(res.status, path).toBe(200);
    return res.json();
  };
  const withQ = (path: string, q: string) => `${path}${path.includes('?') ? '&' : '?'}${q}`;

  /** Every page forward, then every page back: same rows, same order, each once */
  /** The whole list, 100 a page */
  async function everything(path: string) {
    const ids: string[] = [];
    let page = await get(withQ(path, 'limit=100'));
    ids.push(...page.data.map((r) => r.id));
    while (page.meta.nextCursor) {
      page = await get(withQ(path, `limit=100&cursor=${page.meta.nextCursor}`));
      ids.push(...page.data.map((r) => r.id));
    }
    expect(new Set(ids).size, `${path}: each row once`).toBe(ids.length);
    return ids;
  }

  async function walk(path: string) {
    const all = await everything(path);
    // small pages, but not hundreds of them (the logs grow with every test file)
    const size = Math.max(2, Math.ceil(all.length / 25));
    const forward: string[][] = [];
    let page = await get(withQ(path, `limit=${size}`));
    expect(page.meta.prevCursor, `${path}: the first page has no Previous`).toBeNull();
    expect(page.meta.limit).toBe(size);
    expect(page.meta.total).toBe(all.length);
    forward.push(page.data.map((r) => r.id));
    while (page.meta.nextCursor) {
      page = await get(withQ(path, `limit=${size}&cursor=${page.meta.nextCursor}`));
      forward.push(page.data.map((r) => r.id));
      expect(forward.length, `${path}: no endless loop`).toBeLessThan(200);
    }
    expect(forward.flat(), `${path}: forward`).toEqual(all);
    // back from the last page: the same pages, in reverse
    const back: string[][] = [page.data.map((r) => r.id)];
    while (page.meta.prevCursor) {
      page = await get(withQ(path, `limit=${size}&cursor=${page.meta.prevCursor}`));
      back.unshift(page.data.map((r) => r.id));
    }
    expect(back, `${path}: back`).toEqual(forward);
    return all;
  }

  beforeAll(async () => {
    admin = await loginAs('admin@exprovia.test');
    const [site] = await db.select({ id: sites.id }).from(sites).where(eq(sites.slug, 'exprovia-main'));
    siteId = site!.id;
  });

  afterAll(async () => {
    const qa = await db.select({ id: services.id }).from(services).where(like(services.slug, 'qa-cur-%'));
    const ids = qa.map((s) => s.id);
    if (ids.length) {
      await db.delete(m).where(and(eq(m.entityType, 'SERVICE'), inArray(m.entityId, ids)));
      await db.delete(services).where(inArray(services.id, ids));
    }
  });

  it('every list and sort: Next to the end and Previous back, each row once and in order', async () => {
    const lists = [
      '/services',
      '/services?sortBy=title&sortOrder=asc',
      '/services?sortBy=slug&sortOrder=desc',
      '/solutions',
      '/solutions?sortBy=name&sortOrder=asc',
      '/users',
      '/users?sortBy=lastLoginAt&sortOrder=asc', // may be null: still every row
      '/users?sortBy=email&sortOrder=asc',
      '/case-studies',
      '/insights',
      '/reviews',
      '/work',
      '/leads',
      '/leads?sortBy=status&sortOrder=asc',
      '/revalidation/logs',
      '/email/campaigns',
      `/mappings?siteId=${siteId}&entityType=SERVICE_CATEGORY`,
      `/mappings?siteId=${siteId}`,
    ];
    for (const path of lists) await walk(path);
  });

  it('20 a page unless ?limit=, at most 100', async () => {
    expect((await get('/services')).meta.limit).toBe(20);
    expect((await adminReq(admin, 'GET', '/services?limit=101')).status).toBe(400);
  });

  it('a cursor of another list or sort, or a made-up one, is 400 on "cursor", never a 500', async () => {
    const first = await get('/services?limit=1&sortBy=title&sortOrder=asc');
    const other = await adminReq(admin, 'GET', `/services?limit=1&cursor=${first.meta.nextCursor}`);
    expect(other.status).toBe(400);
    expect((await other.json()).error.details[0].path).toBe('cursor');
    expect((await adminReq(admin, 'GET', `/users?cursor=${first.meta.nextCursor}`)).status).toBe(400);

    const id = '00000000-0000-0000-0000-000000000000';
    const S = 'services:updatedAt:desc';
    const bad: [string, string][] = [
      ['/services', 'not-a-cursor'],
      ['/services', encodeCursor([S, 'n', '2026-13-45 10:00:00+00', id])], // no such day
      ['/services', encodeCursor([S, 'x', '2026-12-01 10:00:00+00', id])], // no such way
      ['/services', encodeCursor([S, 'n', '2026-12-01 10:00:00+00', 'abc'])], // not an id
      ['/services', encodeCursor([S, 'n', '2026-12-01 10:00:00+00'])], // a key missing
      [`/mappings?siteId=${siteId}`, encodeCursor(['mappings', 'n', 'SERVICE', '1.5', id])], // not a whole number
    ];
    for (const [path, c] of bad)
      expect((await adminReq(admin, 'GET', withQ(path, `cursor=${c}`))).status, c).toBe(400);
  });

  it('a row added while paging does not shift or repeat the next page', async () => {
    const page1 = await get('/services?limit=2');
    // the newest row: it would be first in the list and push every page by one with page numbers
    await db.insert(services).values(await serviceValues({ slug: 'qa-cur-new', title: 'QA cursor new' }));
    const page2 = await get(`/services?limit=2&cursor=${page1.meta.nextCursor}`);
    const ids1 = page1.data.map((r) => r.id);
    expect(page2.data.some((r) => ids1.includes(r.id))).toBe(false);
    // and Previous from page 2 is page 1 as it was
    const back = await get(`/services?limit=2&cursor=${page2.meta.prevCursor}`);
    expect(back.data.map((r) => r.id)).toEqual(ids1);
  });
});
