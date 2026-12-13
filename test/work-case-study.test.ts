import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../src/config/db';
import { caseStudies, sites } from '../src/db/schema';
import { Revalidation } from '../src/services/revalidation.service';
import { KEY_MAIN, KEY_P1, adminReq, loginAs, publicGet } from './helpers';

// A case study names the project (Work item) it is about: the Work page lists its case studies,
// and the case study page shows "The project". Set only in the case study editor.
const WORK_SLUG = 'qa-cs-work';
const CS_SLUG = 'velora'; // seeded, live on every site

describe('work ↔ case study', () => {
  let writer: string;
  let mainId: string;
  let categoryId: string;
  let workId: string;
  let csId: string;

  const ok = async (res: Response | Promise<Response>, status = 200) => {
    const r = await res;
    expect(r.status, await r.clone().text()).toBe(status);
    return r.json();
  };
  const workPage = async (key: string) => (await publicGet(`/work/${WORK_SLUG}`, key)).json();
  const csPage = async (key: string) =>
    (await (await publicGet(`/case-studies/${CS_SLUG}`, key)).json()).data;

  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
    const [main] = await db.select({ id: sites.id }).from(sites).where(eq(sites.slug, 'exprovia-main'));
    mainId = main!.id;
    const [cs] = await db
      .select({ id: caseStudies.id })
      .from(caseStudies)
      .where(eq(caseStudies.slug, CS_SLUG));
    csId = cs!.id;
    categoryId = (
      await ok(
        adminReq(writer, 'POST', '/work-categories', { slug: 'qa-cs-cat', name: 'QA', status: 'published' }),
        201,
      )
    ).data.id;
    workId = (
      await ok(
        adminReq(writer, 'POST', '/work', {
          name: 'QA Store',
          slug: WORK_SLUG,
          categoryId,
          summary: 'A store rebuilt for tests.',
        }),
        201,
      )
    ).data.id;
    // a live Work page on the main site only: picture, some page content, published
    await ok(
      adminReq(writer, 'PATCH', `/work/${workId}`, {
        headline: 'Smart search for an online store',
        visualKind: 'image',
        visualSrc: 'https://res.cloudinary.com/demo/image/upload/qa-store.png',
        visualAlt: 'The store',
        challenge: 'Shoppers could not find products.',
      }),
    );
    await ok(adminReq(writer, 'PUT', `/work/${workId}/sites`, { siteIds: [mainId] }));
    await ok(adminReq(writer, 'POST', `/work/${workId}/publish`));
    await ok(adminReq(writer, 'POST', `/work/${workId}/page/publish`));
  });

  afterAll(async () => {
    await db.update(caseStudies).set({ workId: null, status: 'published' }).where(eq(caseStudies.id, csId));
    await adminReq(writer, 'DELETE', `/work/${workId}`);
    await adminReq(writer, 'DELETE', `/work-categories/${categoryId}`);
  });

  it('nothing is linked yet: no cards, no project', async () => {
    const work = await workPage(KEY_MAIN);
    expect(work.success).toBe(true);
    expect(work.data.caseStudies).toEqual([]);
    expect((await csPage(KEY_MAIN)).project).toBeNull();
  });

  it('the case study editor picks the Work item; the editors read it back', async () => {
    await ok(adminReq(writer, 'PATCH', `/case-studies/${csId}`, { workId }));
    expect((await ok(adminReq(writer, 'GET', `/case-studies/${csId}`))).data.workId).toBe(workId);
    const work = (await ok(adminReq(writer, 'GET', `/work/${workId}`))).data;
    expect(work.caseStudies).toEqual([
      {
        id: csId,
        slug: CS_SLUG,
        client: expect.any(String),
        headline: expect.any(String),
        status: 'published',
      },
    ]);
  });

  it('the Work page lists it as a card (first 3 metrics), the case study page shows the project', async () => {
    const [card] = (await workPage(KEY_MAIN)).data.caseStudies;
    expect(Object.keys(card).sort()).toEqual(['client', 'cover', 'headline', 'metrics', 'slug', 'summary']);
    expect(card.slug).toBe(CS_SLUG);
    expect(card.metrics.length).toBeLessThanOrEqual(3);
    for (const m of card.metrics) expect(Object.keys(m).sort()).toEqual(['detail', 'label', 'value']);

    expect((await csPage(KEY_MAIN)).project).toEqual({
      slug: WORK_SLUG,
      client: 'QA Store',
      headline: 'Smart search for an online store',
      summary: 'A store rebuilt for tests.',
      image: { src: 'https://res.cloudinary.com/demo/image/upload/qa-store.png', alt: 'The store' },
    });
  });

  it('the project is hidden where its Work page is not live', async () => {
    // portfolio-1 does not show the Work item
    expect((await csPage(KEY_P1)).project).toBeNull();
    // the Work page is taken down: the case study page hides the section
    await ok(adminReq(writer, 'POST', `/work/${workId}/page/unpublish`));
    expect((await csPage(KEY_MAIN)).project).toBeNull();
    await ok(adminReq(writer, 'POST', `/work/${workId}/page/publish`));
    expect((await csPage(KEY_MAIN)).project?.slug).toBe(WORK_SLUG);
  });

  it('a draft case study leaves the Work page', async () => {
    await ok(adminReq(writer, 'POST', `/case-studies/${csId}/unpublish`));
    expect((await workPage(KEY_MAIN)).data.caseStudies).toEqual([]);
    await ok(adminReq(writer, 'POST', `/case-studies/${csId}/publish`));
    expect((await workPage(KEY_MAIN)).data.caseStudies).toHaveLength(1);
  });

  it('each side refreshes the other', async () => {
    const fromCs = await Revalidation.collect('CASE_STUDY', csId);
    expect(fromCs.tags).toEqual(expect.arrayContaining([`case-study:${CS_SLUG}`, `work:${WORK_SLUG}`]));
    expect(fromCs.siteIds).toContain(mainId);
    const fromWork = await Revalidation.collect('WORK', workId);
    expect(fromWork.tags).toEqual(expect.arrayContaining([`work:${WORK_SLUG}`, `case-study:${CS_SLUG}`]));
  });

  it('bad Work ids are refused; null removes the link; deleting the Work item clears it', async () => {
    const patch = (b: object) => adminReq(writer, 'PATCH', `/case-studies/${csId}`, b);
    expect((await patch({ workId: 'not-a-uuid' })).status).toBe(400);
    expect((await patch({ workId: '6f1c9a4e-2b7d-4c1a-9e3f-1a2b3c4d5e6f' })).status).toBe(409);
    await ok(patch({ workId: null }));
    expect((await workPage(KEY_MAIN)).data.caseStudies).toEqual([]);

    await ok(patch({ workId }));
    await ok(adminReq(writer, 'DELETE', `/work/${workId}`));
    const [cs] = await db
      .select({ workId: caseStudies.workId })
      .from(caseStudies)
      .where(eq(caseStudies.id, csId));
    expect(cs!.workId).toBeNull();
  });
});
