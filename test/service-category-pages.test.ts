import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, inArray, like } from 'drizzle-orm';
import { db } from '../src/config/db';
import { contentSiteMappings as m, serviceCategories, services, sites } from '../src/db/schema';
import { devKey } from '../src/db/seed';
import { publicGet, serviceValues } from './helpers';

/*
 * Cursor pagination of the public service categories, on a website of their own (portfolio-3):
 * the category list, and the services of one category.
 */

const KEY = devKey('portfolio-3');
const PREFIX = 'qa-pg-';
const cur = (key: unknown[]) => Buffer.from(JSON.stringify(key)).toString('base64url');

type Card = { slug: string };
type Category = { slug: string; isFeatured: boolean; serviceCount: number; services: Card[] };
type Page<T> = { data: T; meta: { nextCursor: string | null; hasMore: boolean } };

const get = async <T>(path: string): Promise<Page<T>> => {
  const res = await publicGet(path, KEY);
  expect(res.status, path).toBe(200);
  return res.json();
};

/** Every page of a list, following meta.nextCursor */
async function walk<T extends { slug: string }>(path: string, size: number) {
  const join = path.includes('?') ? '&' : '?';
  const out: T[] = [];
  let cursor: string | null = null;
  let pages = 0;
  do {
    const page: Page<T[]> = await get<T[]>(`${path}${join}limit=${size}${cursor ? `&cursor=${cursor}` : ''}`);
    expect(page.data.length).toBeLessThanOrEqual(size);
    expect(page.meta.hasMore).toBe(page.meta.nextCursor !== null);
    out.push(...page.data);
    cursor = page.meta.nextCursor;
    pages++;
  } while (cursor && pages < 50);
  return { items: out, pages };
}

/** a, b, then c and d (same position and title: their id decides), then e, f, g */
const expectServiceOrder = (slugs: string[]) => {
  const q = (x: string) => `${PREFIX}${x}`;
  expect(slugs.slice(0, 2)).toEqual([q('a'), q('b')]);
  expect([...slugs.slice(2, 4)].sort()).toEqual([q('c'), q('d')]);
  expect(slugs.slice(4)).toEqual([q('e'), q('f'), q('g')]);
};

let siteId = '';

beforeAll(async () => {
  const [site] = await db.select({ id: sites.id }).from(sites).where(eq(sites.slug, 'portfolio-3'));
  siteId = site!.id;
  const category = (n: number, status: 'draft' | 'published' = 'published') => ({
    slug: `${PREFIX}cat-${n}`,
    name: `QA category ${n}`,
    tagline: `Tagline ${n}`,
    description: `Description ${n}`,
    cardDescription: `Card ${n}`,
    icon: 'LuSparkles',
    color: '#5B3DF5',
    position: 100 + n,
    status,
  });
  // 1-4 live with services; 5 live but empty; 6 a draft with a service
  const cats = await db
    .insert(serviceCategories)
    .values([1, 2, 3, 4, 5].map((n) => category(n)).concat(category(6, 'draft')))
    .returning({ id: serviceCategories.id, slug: serviceCategories.slug });
  const catId = (n: number) => cats.find((c) => c.slug === `${PREFIX}cat-${n}`)!.id;

  // category 1: 7 live services (two share a position and a title), a draft one, one not on this site
  const svc = async (slug: string, n: number, position: number, title = slug, status?: 'draft') => ({
    ...(await serviceValues({ slug: `${PREFIX}${slug}`, title }, status)),
    categoryId: catId(n),
    categoryPosition: position,
  });
  const rows = await db
    .insert(services)
    .values([
      await svc('a', 1, 0),
      await svc('b', 1, 1),
      await svc('c', 1, 2, 'Same title'),
      await svc('d', 1, 2, 'Same title'),
      await svc('e', 1, 3),
      await svc('f', 1, 4),
      await svc('g', 1, 5),
      await svc('draft', 1, 6, 'Draft', 'draft'),
      await svc('elsewhere', 1, 7),
      await svc('h', 2, 0),
      await svc('i', 3, 0),
      await svc('j', 3, 1),
      await svc('k', 4, 0),
      await svc('l', 6, 0),
    ])
    .returning({ id: services.id, slug: services.slug });

  // Mappings on portfolio-3: categories 3 and 4 share an order (then position decides); 1 and 3 featured
  const order: Record<number, number> = { 1: 1, 2: 2, 3: 3, 4: 3, 5: 5, 6: 6 };
  await db.insert(m).values([
    ...[1, 2, 3, 4, 5, 6].map((n) => ({
      siteId,
      entityType: 'SERVICE_CATEGORY' as const,
      entityId: catId(n),
      displayOrder: order[n]!,
      isFeatured: n === 1 || n === 3,
    })),
    ...rows
      .filter((x) => x.slug !== `${PREFIX}elsewhere`)
      .map((x) => ({ siteId, entityType: 'SERVICE' as const, entityId: x.id })),
  ]);
});

afterAll(async () => {
  const svcIds = (
    await db
      .select({ id: services.id })
      .from(services)
      .where(like(services.slug, `${PREFIX}%`))
  ).map((x) => x.id);
  const catIds = (
    await db
      .select({ id: serviceCategories.id })
      .from(serviceCategories)
      .where(like(serviceCategories.slug, `${PREFIX}%`))
  ).map((x) => x.id);
  if (svcIds.length) await db.delete(m).where(and(eq(m.entityType, 'SERVICE'), inArray(m.entityId, svcIds)));
  if (catIds.length)
    await db.delete(m).where(and(eq(m.entityType, 'SERVICE_CATEGORY'), inArray(m.entityId, catIds)));
  await db.delete(services).where(like(services.slug, `${PREFIX}%`));
  await db.delete(serviceCategories).where(like(serviceCategories.slug, `${PREFIX}%`));
});

describe('GET /service-categories: cursor pagination', () => {
  it('without ?limit: a page of 12, each live category with serviceCount and its first 4 services', async () => {
    const all = await get<Category[]>('/service-categories');
    expect(all.meta).toEqual({ nextCursor: null, hasMore: false });
    expect(all).toEqual(await get<Category[]>('/service-categories?limit=12'));
    // 5 is empty and 6 is a draft: left out. 3 and 4 share an order: position decides
    expect(all.data.map((c) => c.slug)).toEqual([1, 2, 3, 4].map((n) => `${PREFIX}cat-${n}`));
    expect(all.data.map((c) => c.serviceCount)).toEqual([7, 1, 2, 1]);
    expect(all.data[0]!.services).toHaveLength(4);
  });

  it('every category once, in the same order, at any page size; each with its first 4 services', async () => {
    const all = (await get<Category[]>('/service-categories')).data;
    // the first 4 of category 1, in its order: the rest come from /:slug/services
    const first4 = (await get<Category>(`/service-categories/${PREFIX}cat-1`)).data.services.slice(0, 4);
    expect(all[0]!.services).toEqual(first4);
    for (const size of [1, 2, 3]) {
      const { items, pages } = await walk<Category>('/service-categories', size);
      expect(
        items.map((c) => c.slug),
        `limit=${size}`,
      ).toEqual(all.map((c) => c.slug));
      expect(pages).toBe(Math.ceil(all.length / size));
      for (const [i, c] of items.entries()) {
        expect(c.serviceCount).toBe(all[i]!.serviceCount);
        expect(c.services).toEqual(all[i]!.services);
      }
    }
    const [first] = (await get<Category[]>('/service-categories?limit=1')).data;
    expect(first!.serviceCount).toBe(7);
    expect(first!.services).toHaveLength(4);
  });

  it('?featured=true pages too: only the featured ones', async () => {
    const { items } = await walk<Category>('/service-categories?featured=true', 1);
    expect(items.map((c) => c.slug)).toEqual([`${PREFIX}cat-1`, `${PREFIX}cat-3`]);
    expect(items.every((c) => c.isFeatured)).toBe(true);
  });

  it('a bad limit or cursor is 400 on that field, never a 500', async () => {
    for (const [query, path] of [
      ['limit=0', 'limit'],
      ['limit=101', 'limit'],
      ['limit=x', 'limit'],
      ['cursor=nope', 'cursor'],
      [`cursor=${cur([1, 1])}`, 'cursor'],
      [`cursor=${cur([1e20, 1, 'ai-agents'])}`, 'cursor'],
      [`cursor=${cur([1, 1, 'Not A Slug'])}`, 'cursor'],
      [`cursor=${cur([1, 1.5, 'ai-agents'])}`, 'cursor'],
    ]) {
      const res = await publicGet(`/service-categories?${query}`, KEY);
      expect(res.status, query).toBe(400);
      expect((await res.json()).error.details[0].path, query).toBe(path);
    }
  });
});

describe('one category: its services a page at a time', () => {
  const path = `/service-categories/${PREFIX}cat-1`;

  it('without ?limit: the first 12 services (here all 7), with serviceCount and meta.nextCursor null', async () => {
    const page = await get<Category>(path);
    expect(page.data.serviceCount).toBe(7);
    expect(page.data.services).toHaveLength(7);
    expect(page.meta).toEqual({ nextCursor: null, hasMore: false });
    expect(page).toEqual(await get<Category>(`${path}?limit=12`));
  });

  it('?limit= gives the first page and a cursor that /services goes on from', async () => {
    const all = (await get<Category>(path)).data.services;
    const first = await get<Category>(`${path}?limit=3`);
    expect(first.data.serviceCount).toBe(7);
    expect(first.data.services).toEqual(all.slice(0, 3));
    const next = await get<Card[]>(`${path}/services?limit=3&cursor=${first.meta.nextCursor}`);
    expect(next.data).toEqual(all.slice(3, 6));
  });

  it('every service once, in the same order, at any page size (ties: same position and title)', async () => {
    const all = (await get<Category>(path)).data.services.map((s) => s.slug);
    expectServiceOrder(all);
    for (const size of [1, 2, 4]) {
      const { items, pages } = await walk<Card>(`${path}/services`, size);
      expect(
        items.map((s) => s.slug),
        `limit=${size}`,
      ).toEqual(all);
      expect(pages).toBe(Math.ceil(all.length / size));
    }
  });

  it('/services gives 12 unless ?limit=', async () => {
    const page = await get<Card[]>(`${path}/services`);
    expect(page.data).toHaveLength(7);
    expect(page.meta).toEqual({ nextCursor: null, hasMore: false });
  });

  it('a category with no service on this site: [] and serviceCount 0', async () => {
    const page = await get<Category>(`/service-categories/${PREFIX}cat-5`);
    expect(page.data).toMatchObject({ serviceCount: 0, services: [] });
    expect((await get<Card[]>(`/service-categories/${PREFIX}cat-5/services`)).data).toEqual([]);
  });

  it('404 for a draft or missing one, 403 for one this site does not show, 400 for a bad page', async () => {
    for (const p of [`/service-categories/${PREFIX}cat-6`, `/service-categories/${PREFIX}nope`]) {
      expect((await publicGet(p, KEY)).status, p).toBe(404);
      expect((await publicGet(`${p}/services`, KEY)).status, p).toBe(404);
    }
    expect((await publicGet(`${path}/services`, devKey('portfolio-2'))).status).toBe(403);
    for (const [query, field] of [
      ['limit=0', 'limit'],
      ['limit=101', 'limit'],
      ['cursor=nope', 'cursor'],
      [`cursor=${cur([1, 1, 'x', 'not-an-id'])}`, 'cursor'],
      // the old cursor, before the Mappings order was in it
      [`cursor=${cur([1, 'x', '00000000-0000-4000-8000-000000000000'])}`, 'cursor'],
      [`cursor=${cur([1e20, 1, 'x', '00000000-0000-4000-8000-000000000000'])}`, 'cursor'],
      [`cursor=${cur([1, 1, 'x'.repeat(300), '00000000-0000-4000-8000-000000000000'])}`, 'cursor'],
    ]) {
      const res = await publicGet(`${path}/services?${query}`, KEY);
      expect(res.status, query).toBe(400);
      expect((await res.json()).error.details[0].path, query).toBe(field);
    }
    expect((await publicGet(`${path}?limit=0`, KEY)).status).toBe(400);
  });
});

describe('a page is 12 when the website sends no limit', () => {
  const slug = `${PREFIX}many`;

  beforeAll(async () => {
    const [c] = await db
      .insert(serviceCategories)
      .values({
        slug,
        name: 'QA many',
        tagline: 'Many',
        description: 'Many services',
        cardDescription: 'Many services',
        icon: 'LuSparkles',
        color: '#5B3DF5',
        position: 200,
        status: 'published',
      })
      .returning({ id: serviceCategories.id });
    const rows = await db
      .insert(services)
      .values(
        await Promise.all(
          Array.from({ length: 13 }, async (_, i) => ({
            ...(await serviceValues({
              slug: `${PREFIX}many-${String(i).padStart(2, '0')}`,
              title: `Many ${String(i).padStart(2, '0')}`,
            })),
            categoryId: c!.id,
            categoryPosition: i,
          })),
        ),
      )
      .returning({ id: services.id });
    await db
      .insert(m)
      .values([
        { siteId, entityType: 'SERVICE_CATEGORY' as const, entityId: c!.id, displayOrder: 7 },
        ...rows.map((x) => ({ siteId, entityType: 'SERVICE' as const, entityId: x.id })),
      ]);
  });

  it('a category page: its first 12 services, then the 13th from /services', async () => {
    const page = await get<Category>(`/service-categories/${slug}`);
    expect(page.data.serviceCount).toBe(13);
    expect(page.data.services).toHaveLength(12);
    expect(page.meta.hasMore).toBe(true);
    const next = await get<Card[]>(`/service-categories/${slug}/services?cursor=${page.meta.nextCursor}`);
    expect(next.data.map((x) => x.slug)).toEqual([`${PREFIX}many-12`]);
    expect(next.meta.hasMore).toBe(false);
  });

  it('its services: 12 a page', async () => {
    const page = await get<Card[]>(`/service-categories/${slug}/services`);
    expect(page.data).toHaveLength(12);
    expect(page.meta.hasMore).toBe(true);
  });
});
