import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, inArray, like } from 'drizzle-orm';
import { db } from '../src/config/db';
import {
  contentSiteMappings as m,
  SERVICE_CATEGORY_FEATURED_LIMIT,
  serviceCategories,
  sites,
} from '../src/db/schema';
import { adminReq, loginAs } from './helpers';

/* The home page shows a website's featured main services: at most SERVICE_CATEGORY_FEATURED_LIMIT of them. */

describe('featured service categories: at most 6 on one website', () => {
  const PREFIX = 'qa-feat-';
  let writer = '';
  let siteId = '';
  let ids: string[] = [];
  const feature = (entityId: string) =>
    adminReq(writer, 'POST', '/mappings', {
      siteId,
      entityType: 'SERVICE_CATEGORY',
      entityId,
      isFeatured: true,
    });

  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
    const [site] = await db.select({ id: sites.id }).from(sites).where(eq(sites.slug, 'portfolio-4'));
    siteId = site!.id;
    const rows = await db
      .insert(serviceCategories)
      .values(
        Array.from({ length: 7 }, (_, n) => ({
          slug: `${PREFIX}${n}`,
          name: `QA featured ${n}`,
          tagline: 't',
          description: 'd',
          cardDescription: 'c',
          icon: 'LuSparkles',
          color: '#5B3DF5',
          position: 200 + n,
          status: 'published' as const,
        })),
      )
      .returning({ id: serviceCategories.id });
    ids = rows.map((x) => x.id);
  });
  afterAll(async () => {
    await db.delete(m).where(and(eq(m.entityType, 'SERVICE_CATEGORY'), inArray(m.entityId, ids)));
    await db.delete(serviceCategories).where(like(serviceCategories.slug, `${PREFIX}%`));
  });

  const rowOf = async (entityId: string) => {
    const [row] = await db
      .select({ id: m.id })
      .from(m)
      .where(and(eq(m.siteId, siteId), eq(m.entityType, 'SERVICE_CATEGORY'), eq(m.entityId, entityId)));
    return row!.id;
  };

  it(`one more past ${SERVICE_CATEGORY_FEATURED_LIMIT} is 400 FEATURED_LIMIT, on attach and on PATCH; turning one off makes room`, async () => {
    // the seed features all 6 main services on every website
    const featured = await db
      .select({ id: m.id })
      .from(m)
      .where(and(eq(m.siteId, siteId), eq(m.entityType, 'SERVICE_CATEGORY'), eq(m.isFeatured, true)));
    expect(featured).toHaveLength(SERVICE_CATEGORY_FEATURED_LIMIT);

    const over = await feature(ids[0]!);
    expect(over.status).toBe(400);
    expect((await over.json()).error.code).toBe('FEATURED_LIMIT');
    await adminReq(writer, 'POST', '/mappings', { siteId, entityType: 'SERVICE_CATEGORY', entityId: ids[0] });
    const qaRow = await rowOf(ids[0]!);
    expect((await adminReq(writer, 'PATCH', `/mappings/${qaRow}`, { isFeatured: true })).status).toBe(400);

    const seeded = featured[0]!.id;
    expect((await adminReq(writer, 'PATCH', `/mappings/${seeded}`, { isFeatured: false })).status).toBe(200);
    expect((await adminReq(writer, 'PATCH', `/mappings/${qaRow}`, { isFeatured: true })).status).toBe(200);
    expect((await feature(ids[1]!)).status).toBe(400);
    // one that is already featured saves again (it does not count against itself)
    expect((await feature(ids[0]!)).status).toBe(201);

    // as it was
    expect((await adminReq(writer, 'PATCH', `/mappings/${qaRow}`, { isFeatured: false })).status).toBe(200);
    expect((await adminReq(writer, 'PATCH', `/mappings/${seeded}`, { isFeatured: true })).status).toBe(200);
  });
});
