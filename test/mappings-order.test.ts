import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, asc, eq, inArray, like } from 'drizzle-orm';
import { db } from '../src/config/db';
import { contentSiteMappings as m, serviceCategories, services, sites, solutions } from '../src/db/schema';
import { devKey } from '../src/db/seed';
import { cache } from '../src/services/cache.service';
import { adminReq, loginAs, publicGet, serviceValues } from './helpers';

/*
 * The website lists the services of a category, and the solutions of a group, in the order of
 * Mappings on that site (Mappings → Services / Solutions), not in their place in the category.
 */

const SITE = 'portfolio-5';
const PREFIX = 'qa-mo-';
const KEY = devKey(SITE);
let siteId = '';
let cookie = '';
/** every mapping row of these types on the site, as it was: put back after the tests */
let saved: { id: string; displayOrder: number }[] = [];

const json = async <T>(path: string): Promise<T> => {
  await cache.delByPrefix('site:');
  const res = await publicGet(path, KEY);
  expect(res.status, path).toBe(200);
  return (await res.json()).data as T;
};

/** The ids of one type on the site, in Mappings order */
async function mapped(type: 'SERVICE' | 'SOLUTION') {
  const rows = await db
    .select({ entityId: m.entityId })
    .from(m)
    .where(and(eq(m.siteId, siteId), eq(m.entityType, type)))
    .orderBy(asc(m.displayOrder), asc(m.id));
  return rows.map((r) => r.entityId);
}

/** Moves `id` to the top of Mappings on the site, through the admin API */
async function toTop(type: 'SERVICE' | 'SOLUTION', id: string) {
  const ids = await mapped(type);
  const res = await adminReq(cookie, 'PUT', '/mappings/reorder', {
    siteId,
    entityType: type,
    entityIds: [id, ...ids.filter((x) => x !== id)],
  });
  expect(res.status).toBe(200);
}

beforeAll(async () => {
  const [site] = await db.select({ id: sites.id }).from(sites).where(eq(sites.slug, SITE));
  siteId = site!.id;
  cookie = await loginAs('writer@exprovia.test');
  saved = await db.select({ id: m.id, displayOrder: m.displayOrder }).from(m).where(eq(m.siteId, siteId));
});

afterAll(async () => {
  const ids = (
    await db
      .select({ id: services.id })
      .from(services)
      .where(like(services.slug, `${PREFIX}%`))
  ).map((x) => x.id);
  const [cat] = await db
    .select({ id: serviceCategories.id })
    .from(serviceCategories)
    .where(eq(serviceCategories.slug, `${PREFIX}cat`));
  const mine = [...ids, ...(cat ? [cat.id] : [])];
  if (mine.length) await db.delete(m).where(inArray(m.entityId, mine));
  await db.delete(services).where(like(services.slug, `${PREFIX}%`));
  await db.delete(serviceCategories).where(like(serviceCategories.slug, `${PREFIX}%`));
  for (const row of saved) await db.update(m).set({ displayOrder: row.displayOrder }).where(eq(m.id, row.id));
  await cache.delByPrefix('site:');
});

describe('services of a category: in the order of Mappings', () => {
  type Card = { slug: string };
  type Category = { slug: string; services: Card[] };
  const slug = `${PREFIX}cat`;
  let last = { id: '', slug: '' };

  beforeAll(async () => {
    // a category on this site with three live services: a, b, c in its own order
    const [cat] = await db
      .insert(serviceCategories)
      .values({
        slug,
        name: 'QA order',
        tagline: 'Order',
        description: 'Order',
        cardDescription: 'Order',
        icon: 'LuSparkles',
        color: '#5B3DF5',
        position: 300,
        status: 'published',
      })
      .returning({ id: serviceCategories.id });
    const rows = await db
      .insert(services)
      .values(
        await Promise.all(
          ['a', 'b', 'c'].map(async (x, i) => ({
            ...(await serviceValues({ slug: `${PREFIX}${x}`, title: `Order ${x}` })),
            categoryId: cat!.id,
            categoryPosition: i,
          })),
        ),
      )
      .returning({ id: services.id, slug: services.slug });
    await db.insert(m).values([
      { siteId, entityType: 'SERVICE_CATEGORY' as const, entityId: cat!.id, displayOrder: 99 },
      ...rows.map((x, i) => ({
        siteId,
        entityType: 'SERVICE' as const,
        entityId: x.id,
        displayOrder: 100 + i,
      })),
    ]);
    const c = rows.find((x) => x.slug === `${PREFIX}c`)!;
    last = { id: c.id, slug: c.slug };
    // before: the order of the category
    const before = await json<Category>(`/service-categories/${slug}`);
    expect(before.services.map((x) => x.slug)).toEqual(['a', 'b', 'c'].map((x) => `${PREFIX}${x}`));
  });

  it('the last one moved to the top of Mappings comes first, in every list of the category', async () => {
    await toTop('SERVICE', last.id);
    const one = await json<Category>(`/service-categories/${slug}`);
    expect(one.services[0]!.slug).toBe(last.slug);
    const all = await json<Category[]>('/service-categories');
    expect(all.find((c) => c.slug === slug)!.services[0]!.slug).toBe(last.slug);
    const menu = await json<{ slug: string; services: { slug: string }[] }[]>('/service-categories/menu');
    expect(menu.find((c) => c.slug === slug)!.services[0]!.slug).toBe(last.slug);
  });

  it('a page at a time: the cursor follows the same order, nothing lost or twice', async () => {
    await cache.delByPrefix('site:');
    const slugs: string[] = [];
    let cursor: string | null = null;
    do {
      const res = await publicGet(
        `/service-categories/${slug}/services?limit=1${cursor ? `&cursor=${cursor}` : ''}`,
        KEY,
      );
      expect(res.status).toBe(200);
      const json = (await res.json()) as { data: Card[]; meta: { nextCursor: string | null } };
      slugs.push(...json.data.map((x) => x.slug));
      cursor = json.meta.nextCursor;
    } while (cursor);
    expect(slugs).toEqual(['c', 'a', 'b'].map((x) => `${PREFIX}${x}`));
  });

  it('its place in the category does not decide it', async () => {
    const [cat] = await db
      .select({ id: serviceCategories.id })
      .from(serviceCategories)
      .where(eq(serviceCategories.slug, slug));
    const [mine] = await db
      .select({ v: services.categoryPosition })
      .from(services)
      .where(eq(services.id, last.id));
    // still the last in the category, yet first on the website
    const positions = await db
      .select({ v: services.categoryPosition })
      .from(services)
      .where(eq(services.categoryId, cat!.id));
    expect(mine!.v).toBe(Math.max(...positions.map((p) => p.v)));
  });
});

describe('solutions of a group: in the order of Mappings', () => {
  type Group = { id: string; solutions: { slug: string }[] };

  it('the last one moved to the top of Mappings comes first in its group and in the menu', async () => {
    const groups = await json<Group[]>('/solutions');
    const group = groups.find((g) => g.solutions.length >= 2)!;
    const lastSlug = group.solutions.at(-1)!.slug;
    const [row] = await db.select({ id: solutions.id }).from(solutions).where(eq(solutions.slug, lastSlug));
    await toTop('SOLUTION', row!.id);

    const after = await json<Group[]>('/solutions');
    expect(after.find((g) => g.id === group.id)!.solutions[0]!.slug).toBe(lastSlug);
    const menu = await json<{ id: string; solutions: { slug: string }[] }[]>('/solutions/menu');
    expect(menu.find((g) => g.id === group.id)!.solutions[0]!.slug).toBe(lastSlug);
  });
});
