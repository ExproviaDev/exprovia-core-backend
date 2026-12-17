import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '../src/config/db';
import { contentSiteMappings as m, sites, WORK_FEATURED_LIMIT } from '../src/db/schema';
import { devKey } from '../src/db/seed';
import { KEY_MAIN, adminReq, loginAs, publicGet } from './helpers';

/*
 * The home page projects: GET /work/featured gives the live projects featured for the site, in its order,
 * and Mappings lets at most WORK_FEATURED_LIMIT (4) be featured on one website. Run on portfolio-5, so the
 * other Work tests on exprovia-main are not touched.
 */

const KEY_P5 = devKey('portfolio-5');

const ok = async (res: Response | Promise<Response>, status = 200) => {
  const r = await res;
  expect(r.status, await r.clone().text()).toBe(status);
  return r.json();
};

describe('work: featured on the home page, at most 4', () => {
  let writer: string;
  let siteId: string;
  const works: string[] = [];
  let industryId: string;

  const rowOf = async (workId: string) => {
    const [row] = await db
      .select({ id: m.id })
      .from(m)
      .where(and(eq(m.siteId, siteId), eq(m.entityType, 'WORK'), eq(m.entityId, workId)));
    return row!.id;
  };
  const feature = async (workId: string, on = true) =>
    adminReq(writer, 'PATCH', `/mappings/${await rowOf(workId)}`, { isFeatured: on });
  const featured = async () =>
    ((await ok(publicGet('/work/featured', KEY_P5))).data as { slug: string }[]).map((x) => x.slug);

  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
    const [site] = await db.select({ id: sites.id }).from(sites).where(eq(sites.slug, 'portfolio-5'));
    siteId = site!.id;
    industryId = (
      await ok(
        adminReq(writer, 'POST', '/work-categories', {
          slug: 'qa-feat-industry',
          name: 'QA Feat',
          status: 'published',
        }),
        201,
      )
    ).data.id;
    for (let i = 1; i <= WORK_FEATURED_LIMIT + 1; i += 1) {
      const id = (
        await ok(adminReq(writer, 'POST', '/work', { slug: `qa-feat-${i}`, title: `Feat ${i}` }), 201)
      ).data.id as string;
      works.push(id);
      await ok(
        adminReq(writer, 'PATCH', `/work/${id}`, {
          screenshotSrc: `/images/work/qa-feat-${i}.png`,
          screenshotAlt: `Feat ${i}`,
          categoryIds: [industryId],
        }),
      );
      await ok(adminReq(writer, 'PUT', `/work/${id}/sites`, { siteIds: [siteId] }));
      await ok(adminReq(writer, 'POST', `/work/${id}/publish`));
    }
  });

  afterAll(async () => {
    for (const id of works) await adminReq(writer, 'DELETE', `/work/${id}`);
    await adminReq(writer, 'DELETE', `/work-categories/${industryId}`);
  });

  it('none featured: an empty list', async () => {
    expect(await featured()).toEqual([]);
  });

  it('4 can be featured; the 5th is refused with a plain message', async () => {
    for (const id of works.slice(0, WORK_FEATURED_LIMIT)) await ok(feature(id));
    const fifth = await feature(works[WORK_FEATURED_LIMIT]!);
    expect(fifth.status).toBe(400);
    const error = (await fifth.json()).error;
    expect(error.code).toBe('FEATURED_LIMIT');
    expect(error.message).toContain('At most 4 projects');
  });

  it('the website gets the featured ones as grid cards, in the site order', async () => {
    expect(await featured()).toEqual(['qa-feat-1', 'qa-feat-2', 'qa-feat-3', 'qa-feat-4']);
    const [first] = (await ok(publicGet('/work/featured', KEY_P5))).data;
    expect(Object.keys(first).sort()).toEqual(
      [
        'featuredImage',
        'hasPage',
        'industries',
        'liveSite',
        'platforms',
        'plugins',
        'slug',
        'summary',
        'title',
      ].sort(),
    );
    // taking one offline frees its place
    await ok(adminReq(writer, 'POST', `/work/${works[1]}/unpublish`));
    expect(await featured()).toEqual(['qa-feat-1', 'qa-feat-3', 'qa-feat-4']);
    await ok(feature(works[WORK_FEATURED_LIMIT]!));
    expect(await featured()).toContain('qa-feat-5');
  });

  it('another website does not get them', async () => {
    const main = ((await ok(publicGet('/work/featured', KEY_MAIN))).data as { slug: string }[]).map(
      (x) => x.slug,
    );
    expect(main.some((s) => s.startsWith('qa-feat-'))).toBe(false);
  });
});
