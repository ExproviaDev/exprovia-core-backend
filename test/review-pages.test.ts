import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, inArray, like } from 'drizzle-orm';
import { db } from '../src/config/db';
import { contentSiteMappings as m, reviews, sites } from '../src/db/schema';
import { cache } from '../src/services/cache.service';
import { REVIEW_PAGE_SIZE } from '../src/validators/review.validator';
import { KEY_P1, adminReq, loginAs, publicGet } from './helpers';

// GET /public/reviews comes a page at a time: 12 unless ?limit=, the next page with &cursor=.
const QA = 'QA Paged';

type Page = { data: { id: string; name: string }[]; meta: { nextCursor: string | null; hasMore: boolean } };
const get = async (path: string): Promise<Page> => {
  const res = await publicGet(path, KEY_P1);
  expect(res.status, path).toBe(200);
  return res.json();
};

/** Every page of ?limit=n, following meta.nextCursor to the end */
async function walk(limit: number) {
  const ids: string[] = [];
  let cursor: string | null = null;
  let pages = 0;
  do {
    const page: Page = await get(`/reviews?limit=${limit}${cursor ? `&cursor=${cursor}` : ''}`);
    expect(page.data.length).toBeLessThanOrEqual(limit);
    ids.push(...page.data.map((r) => r.id));
    cursor = page.meta.nextCursor;
    expect(page.meta.hasMore).toBe(cursor !== null);
    pages++;
  } while (cursor && pages < 50);
  return { ids, pages };
}

describe('public reviews: cursor pagination', () => {
  let writer: string;
  let p1Id: string;

  async function addReview(name: string) {
    const res = await adminReq(writer, 'POST', '/reviews', { name, quote: 'Good.', rating: 5 });
    expect(res.status).toBe(201);
    const id = (await res.json()).data.id as string;
    expect((await adminReq(writer, 'PUT', `/reviews/${id}/sites`, { siteIds: [p1Id] })).status).toBe(200);
    expect((await adminReq(writer, 'POST', `/reviews/${id}/publish`)).status).toBe(200);
    return id;
  }

  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
    const [p1] = await db.select({ id: sites.id }).from(sites).where(eq(sites.slug, 'portfolio-1'));
    p1Id = p1!.id;
    // more than one default page on portfolio-1
    for (let i = 1; i <= REVIEW_PAGE_SIZE + 2; i++) await addReview(`${QA} ${String(i).padStart(2, '0')}`);
    await cache.delByPrefix('site:');
  });

  afterAll(async () => {
    const rows = await db
      .select({ id: reviews.id })
      .from(reviews)
      .where(like(reviews.name, `${QA}%`));
    const ids = rows.map((r) => r.id);
    if (ids.length) {
      await db.delete(m).where(and(eq(m.entityType, 'REVIEW'), inArray(m.entityId, ids)));
      await db.delete(reviews).where(inArray(reviews.id, ids));
    }
    await cache.delByPrefix('site:');
  });

  it(`sends ${REVIEW_PAGE_SIZE} by default, with meta.nextCursor for the rest`, async () => {
    const first = await get('/reviews');
    expect(first.data).toHaveLength(REVIEW_PAGE_SIZE);
    expect(first.meta).toEqual({ nextCursor: expect.any(String), hasMore: true });
  });

  it('takes ?limit= (more or fewer), up to 100', async () => {
    expect((await get('/reviews?limit=5')).data).toHaveLength(5);
    const all = await get('/reviews?limit=100');
    expect(all.data.length).toBeGreaterThan(REVIEW_PAGE_SIZE);
    expect(all.meta).toEqual({ nextCursor: null, hasMore: false });
  });

  it('every review once, in the same order as one big page, at any page size', async () => {
    const all = (await get('/reviews?limit=100')).data.map((r) => r.id);
    for (const size of [1, 3, REVIEW_PAGE_SIZE]) {
      const { ids, pages } = await walk(size);
      expect(ids, `limit=${size}`).toEqual(all);
      expect(pages).toBe(Math.ceil(all.length / size));
    }
  });

  it('a review added between pages does not shift or repeat the next page', async () => {
    const before = (await get('/reviews?limit=100')).data.map((r) => r.id);
    const one = await get('/reviews?limit=4');
    // the new one goes first in the Mappings order
    const fresh = await addReview(`${QA} new`);
    await db
      .update(m)
      .set({ displayOrder: -1 })
      .where(and(eq(m.entityType, 'REVIEW'), eq(m.entityId, fresh), eq(m.siteId, p1Id)));
    await cache.delByPrefix('site:');
    const two = await get(`/reviews?limit=4&cursor=${one.meta.nextCursor}`);
    expect(two.data.map((r) => r.id)).toEqual(before.slice(4, 8));
    expect((await get('/reviews?limit=1')).data[0]!.id).toBe(fresh);
  });

  it('a bad limit or cursor is 400 on that field', async () => {
    const ID = '00000000-0000-4000-8000-000000000000';
    const cur = (key: unknown[]) => Buffer.from(JSON.stringify(key)).toString('base64url');
    const bad = cur([1, 'not a time', ID]);
    for (const [query, path] of [
      ['limit=0', 'limit'],
      ['limit=101', 'limit'],
      ['limit=abc', 'limit'],
      ['cursor=nope', 'cursor'],
      [`cursor=${bad}`, 'cursor'],
      // the right shape but no such time, or an order too big for the database: 400, never a 500
      ...['2031-13-45 10:00:00+00', '2031-02-30 10:00:00+00', '2026-12-15 25:00:00+00'].map((t) => [
        `cursor=${cur([1, t, ID])}`,
        'cursor',
      ]),
      [`cursor=${cur([1e20, '2026-12-15 10:00:00+00', ID])}`, 'cursor'],
    ]) {
      const res = await publicGet(`/reviews?${query}`, KEY_P1);
      expect(res.status, query).toBe(400);
      expect((await res.json()).error.details[0].path, query).toBe(path);
    }
  });

  it('featured and summary are not paged', async () => {
    const summary = (await (await publicGet('/reviews/summary', KEY_P1)).json()).data;
    expect(summary.count).toBeGreaterThan(REVIEW_PAGE_SIZE);
    const featured = await (await publicGet('/reviews/featured', KEY_P1)).json();
    expect(Array.isArray(featured.data)).toBe(true);
    expect(featured.meta).toBeUndefined();
  });
});
