import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { and, eq, like } from 'drizzle-orm';
import { db } from '../src/config/db';
import { contentSiteMappings as m, REVIEW_FEATURED_LIMIT, reviews, sites } from '../src/db/schema';
import { SEED_REVIEWS } from '../src/db/seedReviews';
import { KEY_MAIN, KEY_P1, adminReq, loginAs, publicGet } from './helpers';

// The home page shows the featured reviews of its website: at most 6, set in Mappings → Reviews.
const QA = 'QA Featured';
const featured = async (key: string) =>
  (await (await publicGet('/reviews/featured', key)).json()).data as { id: string; featured: boolean }[];

describe('featured reviews (the home page)', () => {
  let writer: string;
  let mainId: string;
  let p1Id: string;
  const ids: string[] = [];

  const feature = (siteId: string, entityId: string, on = true, displayOrder?: number) =>
    adminReq(writer, 'POST', '/mappings', {
      siteId,
      entityType: 'REVIEW',
      entityId,
      isFeatured: on,
      ...(displayOrder !== undefined ? { displayOrder } : {}),
    });

  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
    const all = await db.select({ id: sites.id, slug: sites.slug }).from(sites);
    mainId = all.find((s) => s.slug === 'exprovia-main')!.id;
    p1Id = all.find((s) => s.slug === 'portfolio-1')!.id;
    // seven live reviews on the main site, not featured yet (the seed already features one)
    for (let i = 1; i <= 7; i++) {
      const res = await adminReq(writer, 'POST', '/reviews', {
        name: `${QA} ${i}`,
        quote: 'Good.',
        rating: 5,
      });
      expect(res.status).toBe(201);
      const id = (await res.json()).data.id as string;
      ids.push(id);
      expect(
        (await adminReq(writer, 'PUT', `/reviews/${id}/sites`, { siteIds: [mainId, p1Id] })).status,
      ).toBe(200);
      expect((await adminReq(writer, 'POST', `/reviews/${id}/publish`)).status).toBe(200);
    }
  });
  afterAll(async () => {
    for (const r of await db
      .select({ id: reviews.id })
      .from(reviews)
      .where(like(reviews.name, `${QA}%`)))
      await adminReq(writer, 'DELETE', `/reviews/${r.id}`);
  });

  it('lists only the featured reviews of this site, in Mappings order', async () => {
    const seeded = SEED_REVIEWS.length; // the seed features the first one only
    expect((await featured(KEY_MAIN)).length).toBe(1);
    expect((await feature(mainId, ids[0]!, true, seeded + 10)).status).toBe(201);
    expect((await feature(mainId, ids[1]!, true, 0)).status).toBe(201);
    const list = await featured(KEY_MAIN);
    expect(list.map((r) => r.id)).toEqual([ids[1], expect.any(String), ids[0]]);
    expect(list.every((r) => r.featured)).toBe(true);
  });

  it(`a website features at most ${REVIEW_FEATURED_LIMIT}: one more is refused, on attach and on PATCH`, async () => {
    // 3 featured now (seed + 2); 3 more reaches the limit
    for (const id of ids.slice(2, 5)) expect((await feature(mainId, id)).status).toBe(201);
    expect((await featured(KEY_MAIN)).length).toBe(REVIEW_FEATURED_LIMIT);

    const over = await feature(mainId, ids[5]!);
    expect(over.status).toBe(400);
    expect((await over.json()).error.code).toBe('FEATURED_LIMIT');

    const [row] = await db
      .select({ id: m.id })
      .from(m)
      .where(and(eq(m.siteId, mainId), eq(m.entityType, 'REVIEW'), eq(m.entityId, ids[6]!)));
    const patch = await adminReq(writer, 'PATCH', `/mappings/${row!.id}`, { isFeatured: true });
    expect(patch.status).toBe(400);

    // saving one that is already featured is fine (it does not count against itself)
    expect((await feature(mainId, ids[0]!, true)).status).toBe(201);
    expect((await featured(KEY_MAIN)).length).toBe(REVIEW_FEATURED_LIMIT);
  });

  it('turning one off makes room; each website has its own six', async () => {
    expect((await feature(mainId, ids[0]!, false)).status).toBe(201);
    expect((await feature(mainId, ids[5]!)).status).toBe(201);
    expect((await featured(KEY_MAIN)).map((r) => r.id)).toContain(ids[5]);

    // portfolio-1 is not full: the same reviews can be featured there
    expect((await feature(p1Id, ids[6]!)).status).toBe(201);
    expect((await featured(KEY_P1)).map((r) => r.id)).toContain(ids[6]);
    expect((await featured(KEY_MAIN)).map((r) => r.id)).not.toContain(ids[6]);
  });

  it('a featured review that goes offline leaves the home page', async () => {
    expect((await adminReq(writer, 'POST', `/reviews/${ids[5]}/unpublish`)).status).toBe(200);
    expect((await featured(KEY_MAIN)).map((r) => r.id)).not.toContain(ids[5]);
  });
});
