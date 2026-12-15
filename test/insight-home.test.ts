import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, eq, inArray, like } from 'drizzle-orm';
import { db } from '../src/config/db';
import {
  contentSiteMappings as m,
  INSIGHT_HOME_LIMIT,
  INSIGHT_PICK_LIMIT,
  insightCategories,
  insights,
  reviews,
  sites,
} from '../src/db/schema';
import { cache } from '../src/services/cache.service';
import { Revalidation } from '../src/services/revalidation.service';
import { KEY_MAIN, KEY_P1, adminReq, loginAs, publicGet } from './helpers';

// The home page shows only the articles the admin put on it (Mappings → Insights → On the home page), at
// most 6. Each website has one Editor's pick at most.
const PREFIX = 'zz-home-';
const COVER = 'https://res.cloudinary.com/demo/image/upload/insight-cover.webp';

let writer = '';
let mainId = '';
let p1Id = '';
const ids: string[] = [];

const home = async (key: string) => {
  await cache.delByPrefix('site:');
  const res = await publicGet('/home-insights', key);
  expect(res.status).toBe(200);
  return (await res.json()).data as { slug: string; featured: boolean }[];
};
const slugs = (list: { slug: string }[]) => list.map((x) => x.slug.replace(PREFIX, ''));

/** POST /mappings for an article on a site: attach or update its switches */
const put = (siteId: string, entityId: string, body: Record<string, unknown>) =>
  adminReq(writer, 'POST', '/mappings', { siteId, entityType: 'INSIGHT', entityId, ...body });

async function rowId(siteId: string, entityId: string) {
  const [row] = await db
    .select({ id: m.id })
    .from(m)
    .where(and(eq(m.siteId, siteId), eq(m.entityType, 'INSIGHT'), eq(m.entityId, entityId)));
  return row!.id;
}

beforeAll(async () => {
  writer = await loginAs('writer@exprovia.test');
  const all = await db.select({ id: sites.id, slug: sites.slug }).from(sites);
  mainId = all.find((s) => s.slug === 'exprovia-main')!.id;
  p1Id = all.find((s) => s.slug === 'portfolio-1')!.id;
  const [cat] = await db.select().from(insightCategories).where(eq(insightCategories.slug, 'ai-agents'));
  // eight published articles on both sites, none on the home page yet
  for (let i = 1; i <= 8; i++) {
    const res = await adminReq(writer, 'POST', '/insights', {
      title: `Home ${i}`,
      slug: `${PREFIX}a${i}`,
      excerpt: 'x',
      categoryId: cat!.id,
    });
    expect(res.status).toBe(201);
    const id = (await res.json()).data.id as string;
    ids.push(id);
    await adminReq(writer, 'PATCH', `/insights/${id}`, { coverUrl: COVER, coverAlt: 'Cover' });
    await adminReq(writer, 'PUT', `/insights/${id}/blocks`, {
      blocks: [{ type: 'paragraph', text: 'Body.' }],
    });
    expect((await adminReq(writer, 'PUT', `/insights/${id}/sites`, { siteIds: [mainId, p1Id] })).status).toBe(
      200,
    );
    expect((await adminReq(writer, 'POST', `/insights/${id}/publish`)).status).toBe(200);
  }
});

afterAll(async () => {
  const rows = await db
    .select({ id: insights.id })
    .from(insights)
    .where(like(insights.slug, `${PREFIX}%`));
  const all = rows.map((r) => r.id);
  if (all.length) {
    await db.delete(m).where(and(eq(m.entityType, 'INSIGHT'), inArray(m.entityId, all)));
    await db.delete(insights).where(inArray(insights.id, all));
  }
  await cache.delByPrefix('site:');
});

describe('home page insights', () => {
  it('is [] until the admin puts articles on it: nothing else is added', async () => {
    expect(await home(KEY_MAIN)).toEqual([]);
  });

  it('lists only the chosen articles, in the Mappings order, with the same card shape', async () => {
    expect((await put(mainId, ids[0]!, { isOnHome: true, displayOrder: 20 })).status).toBe(201);
    expect((await put(mainId, ids[1]!, { isOnHome: true, displayOrder: 10 })).status).toBe(201);
    const list = await home(KEY_MAIN);
    expect(slugs(list)).toEqual(['a2', 'a1']);
    expect(Object.keys(list[0]!).sort()).toEqual(
      [
        'slug',
        'title',
        'excerpt',
        'category',
        'tone',
        'color',
        'cover',
        'publishedAt',
        'updatedAt',
        'readMinutes',
        'author',
        'featured',
        'published',
      ].sort(),
    );
    // another website has its own home page
    expect(await home(KEY_P1)).toEqual([]);
  });

  it(`at most ${INSIGHT_HOME_LIMIT} per website: one more is 400 HOME_LIMIT, on attach and on PATCH`, async () => {
    for (const id of ids.slice(2, INSIGHT_HOME_LIMIT))
      expect((await put(mainId, id, { isOnHome: true })).status).toBe(201);
    expect((await home(KEY_MAIN)).length).toBe(INSIGHT_HOME_LIMIT);

    const over = await put(mainId, ids[6]!, { isOnHome: true });
    expect(over.status).toBe(400);
    expect((await over.json()).error.code).toBe('HOME_LIMIT');
    const patch = await adminReq(writer, 'PATCH', `/mappings/${await rowId(mainId, ids[7]!)}`, {
      isOnHome: true,
    });
    expect(patch.status).toBe(400);
    expect((await patch.json()).error.code).toBe('HOME_LIMIT');

    // saving one that is already on it is fine (it does not count against itself)
    expect((await put(mainId, ids[0]!, { isOnHome: true })).status).toBe(201);
    // portfolio-1 is not full
    expect((await put(p1Id, ids[6]!, { isOnHome: true })).status).toBe(201);
    expect(slugs(await home(KEY_P1))).toEqual(['a7']);
  });

  it('turning one off makes room; an unpublished one leaves the home page', async () => {
    const off = await adminReq(writer, 'PATCH', `/mappings/${await rowId(mainId, ids[0]!)}`, {
      isOnHome: false,
    });
    expect(off.status).toBe(200);
    expect((await put(mainId, ids[6]!, { isOnHome: true })).status).toBe(201);
    expect(slugs(await home(KEY_MAIN))).toContain('a7');
    expect(slugs(await home(KEY_MAIN))).not.toContain('a1');

    expect((await adminReq(writer, 'POST', `/insights/${ids[6]}/unpublish`)).status).toBe(200);
    expect(slugs(await home(KEY_MAIN))).not.toContain('a7');
    expect((await adminReq(writer, 'POST', `/insights/${ids[6]}/publish`)).status).toBe(200);
  });

  it('unpublishing takes the article off every home page, so its place is free again', async () => {
    // a7 back on both home pages (the test before unpublished it); main is full again (6)
    expect((await put(mainId, ids[6]!, { isOnHome: true })).status).toBe(201);
    expect((await put(p1Id, ids[6]!, { isOnHome: true })).status).toBe(201);
    expect(slugs(await home(KEY_MAIN))).toHaveLength(INSIGHT_HOME_LIMIT);
    expect(slugs(await home(KEY_P1))).toContain('a7');
    const isOnHome = async (siteId: string) =>
      (
        await db
          .select({ v: m.isOnHome })
          .from(m)
          .where(eq(m.id, await rowId(siteId, ids[6]!)))
      )[0]!.v;

    expect((await adminReq(writer, 'POST', `/insights/${ids[6]}/unpublish`)).status).toBe(200);
    expect(await isOnHome(mainId)).toBe(false);
    expect(await isOnHome(p1Id)).toBe(false);
    expect(slugs(await home(KEY_P1))).not.toContain('a7');
    // the free place takes another article without the admin switching a7 off by hand
    expect((await put(mainId, ids[0]!, { isOnHome: true })).status).toBe(201);

    // publishing again does not put it back: the admin chooses the home page
    expect((await adminReq(writer, 'POST', `/insights/${ids[6]}/publish`)).status).toBe(200);
    expect(slugs(await home(KEY_MAIN))).not.toContain('a7');
    expect(await isOnHome(mainId)).toBe(false);
  });

  it('a change refreshes the home-insights tag (switch, reorder, article)', async () => {
    const spy = vi.spyOn(Revalidation, 'dispatch');
    await adminReq(writer, 'PATCH', `/mappings/${await rowId(mainId, ids[1]!)}`, { isOnHome: true });
    expect(spy.mock.calls.at(-1)![0].tags).toContain('home-insights');
    await adminReq(writer, 'PUT', '/mappings/reorder', {
      siteId: mainId,
      entityType: 'INSIGHT',
      entityIds: [...ids].reverse(),
    });
    expect(spy.mock.calls.at(-1)![0].tags).toContain('home-insights');
    await adminReq(writer, 'PATCH', `/insights/${ids[1]}`, { title: 'Home 2 renamed' });
    expect(spy.mock.calls.at(-1)![0].tags).toContain('home-insights');
    spy.mockRestore();
  });

  it('a draft cannot go on the home page, and an old draft row never holds a place', async () => {
    const draft = ids[7]!;
    expect((await adminReq(writer, 'POST', `/insights/${draft}/unpublish`)).status).toBe(200);
    const res = await put(p1Id, draft, { isOnHome: true });
    expect(res.status).toBe(400);
    expect((await res.json()).error.details[0].path).toBe('isOnHome');
    const patch = await adminReq(writer, 'PATCH', `/mappings/${await rowId(p1Id, draft)}`, {
      isOnHome: true,
    });
    expect(patch.status).toBe(400);

    // a draft left on the home page from before (set in the database) does not count towards the 6
    await db
      .update(m)
      .set({ isOnHome: false })
      .where(and(eq(m.siteId, p1Id), eq(m.entityType, 'INSIGHT')));
    await db
      .update(m)
      .set({ isOnHome: true })
      .where(eq(m.id, await rowId(p1Id, draft)));
    for (const id of ids.slice(0, INSIGHT_HOME_LIMIT))
      expect((await put(p1Id, id, { isOnHome: true })).status).toBe(201);
    expect(slugs(await home(KEY_P1))).toHaveLength(INSIGHT_HOME_LIMIT);

    await db
      .update(m)
      .set({ isOnHome: false })
      .where(and(eq(m.siteId, p1Id), eq(m.entityType, 'INSIGHT')));
    expect((await adminReq(writer, 'POST', `/insights/${draft}/publish`)).status).toBe(200);
  });

  it('only insights have the home page switch', async () => {
    const [review] = await db.select({ id: reviews.id }).from(reviews).limit(1);
    const res = await adminReq(writer, 'POST', '/mappings', {
      siteId: mainId,
      entityType: 'REVIEW',
      entityId: review!.id,
      isOnHome: true,
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error.details[0].path).toBe('isOnHome');
  });
});

describe("Editor's pick", () => {
  it(`at most ${INSIGHT_PICK_LIMIT} per website: a second one is 400 FEATURED_LIMIT`, async () => {
    expect((await put(mainId, ids[0]!, { isFeatured: true })).status).toBe(201);
    const second = await put(mainId, ids[1]!, { isFeatured: true });
    expect(second.status).toBe(400);
    const body = await second.json();
    expect(body.error.code).toBe('FEATURED_LIMIT');
    expect(body.error.message).toMatch(/Editor's pick/);
    const patch = await adminReq(writer, 'PATCH', `/mappings/${await rowId(mainId, ids[2]!)}`, {
      isFeatured: true,
    });
    expect(patch.status).toBe(400);

    // the same one again is fine; another website has its own pick
    expect((await put(mainId, ids[0]!, { isFeatured: true })).status).toBe(201);
    expect((await put(p1Id, ids[1]!, { isFeatured: true })).status).toBe(201);
  });

  it('turning the pick off lets another one be the pick', async () => {
    expect((await put(mainId, ids[0]!, { isFeatured: false })).status).toBe(201);
    expect((await put(mainId, ids[1]!, { isFeatured: true })).status).toBe(201);
    await cache.delByPrefix('site:');
    const picks = (await (await publicGet('/insights?featured=true', KEY_MAIN)).json()).data;
    expect(picks.map((x: { slug: string }) => x.slug)).toEqual([`${PREFIX}a2`]);
  });

  it('a draft cannot be the Editor’s pick; unpublishing the pick frees its place', async () => {
    // a2 is the pick on main: unpublishing it turns the pick off everywhere
    expect((await adminReq(writer, 'POST', `/insights/${ids[1]}/unpublish`)).status).toBe(200);
    const [row] = await db
      .select({ v: m.isFeatured })
      .from(m)
      .where(eq(m.id, await rowId(mainId, ids[1]!)));
    expect(row!.v).toBe(false);
    // the draft cannot be made the pick again
    const res = await put(mainId, ids[1]!, { isFeatured: true });
    expect(res.status).toBe(400);
    expect((await res.json()).error.details[0].path).toBe('isFeatured');
    // and the place is free for a live one without switching anything off by hand
    expect((await put(mainId, ids[2]!, { isFeatured: true })).status).toBe(201);

    // an old draft pick (set in the database) never blocks a live one
    await db
      .update(m)
      .set({ isFeatured: false })
      .where(and(eq(m.siteId, mainId), eq(m.entityType, 'INSIGHT')));
    await db
      .update(m)
      .set({ isFeatured: true })
      .where(eq(m.id, await rowId(mainId, ids[1]!)));
    expect((await put(mainId, ids[3]!, { isFeatured: true })).status).toBe(201);
    expect((await adminReq(writer, 'POST', `/insights/${ids[1]}/publish`)).status).toBe(200);
  });
});
