import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq, like } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../src/config/db';
import { reviews, sites } from '../src/db/schema';
import { SEED_REVIEWS } from '../src/db/seedReviews';
import { Revalidation } from '../src/services/revalidation.service';
import { KEY_MAIN, KEY_P1, adminReq, loginAs, publicGet } from './helpers';

/*
 * The website's contract (exprovia-web-frontend src/schemas/review.schema.ts), strict: the backend
 * sends exactly these fields (color is extra: the exact #RRGGBB next to its nearest tone).
 * null means "not provided".
 */
const reviewSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string().min(1),
    project: z.string().min(1).nullable(),
    quote: z.string().min(1),
    rating: z.number().int().min(1).max(5),
    avatarUrl: z
      .string()
      .regex(/^\/(?!\/)|^https:\/\//)
      .nullable(),
    tone: z.enum(['p', 's', 't']).nullable(),
    color: z
      .string()
      .regex(/^#[0-9A-F]{6}$/)
      .nullable(),
    featured: z.boolean(),
  })
  .strict();

type PublicReview = z.infer<typeof reviewSchema>;
const body = async (path: string, key: string) => (await publicGet(path, key)).json();
const list = async (key: string): Promise<PublicReview[]> => (await body('/reviews', key)).data;
const ok = async (res: Response | Promise<Response>, status = 200) => {
  const r = await res;
  expect(r.status, await r.clone().text()).toBe(status);
  return r.json();
};
const QA = 'QA Reviewer';

describe('reviews', () => {
  let writer: string;
  let admin: string;
  let mainId: string;
  let id: string;
  let categoryId: string;
  let workId: string;

  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
    admin = await loginAs('admin@exprovia.test');
    const [main] = await db.select({ id: sites.id }).from(sites).where(eq(sites.slug, 'exprovia-main'));
    mainId = main!.id;
    const cat = await ok(
      adminReq(writer, 'POST', '/work-categories', {
        slug: 'qa-review-cat',
        name: 'QA',
        status: 'published',
      }),
      201,
    );
    categoryId = cat.data.id;
    const work = await ok(
      adminReq(writer, 'POST', '/work', {
        name: 'QA Client',
        slug: 'qa-review-work',
        categoryId,
        summary: 'A Work item for review tests.',
      }),
      201,
    );
    workId = work.data.id;
  });
  afterAll(async () => {
    for (const r of await db
      .select({ id: reviews.id })
      .from(reviews)
      .where(like(reviews.name, `${QA}%`)))
      await adminReq(admin, 'DELETE', `/reviews/${r.id}`);
    await adminReq(admin, 'DELETE', `/work/${workId}`);
    await adminReq(admin, 'DELETE', `/work-categories/${categoryId}`);
  });

  it('the seeded reviews come back in the website shape, in Mappings order, the first featured', async () => {
    const data = await list(KEY_MAIN);
    for (const r of data) expect(reviewSchema.safeParse(r).error).toBeUndefined();
    expect(data.map((r) => r.name)).toEqual(SEED_REVIEWS.map((r) => r.name));
    expect(data.map((r) => r.featured)).toEqual([true, false, false]);
    // a colour goes as itself and as the nearest website tone; none = the website picks
    expect(data.map((r) => [r.color, r.tone])).toEqual([
      ['#5B3DF5', 'p'],
      ['#E85F2A', 's'],
      [null, null],
    ]);
  });

  it('the summary is the average and count of the reviews this site shows', async () => {
    const ratings = SEED_REVIEWS.map((r) => r.rating);
    const average = Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10;
    expect((await body('/reviews/summary', KEY_MAIN)).data).toEqual({ average, count: ratings.length });
  });

  it('a new review is a draft on no website, then shows only where it is mapped and live', async () => {
    const created = await ok(
      adminReq(writer, 'POST', '/reviews', {
        name: QA,
        quote: 'Great work.',
        rating: 3,
        workId,
        avatarUrl: 'https://res.cloudinary.com/demo/image/upload/qa.png',
        color: '#0b8f6e',
      }),
      201,
    );
    id = created.data.id;
    expect(created.data).toMatchObject({ status: 'draft', workId, color: '#0B8F6E', siteIds: [] });

    await ok(adminReq(writer, 'PUT', `/reviews/${id}/sites`, { siteIds: [mainId] }));
    const ids = async (key: string) => (await list(key)).map((r) => r.id);
    expect(await ids(KEY_MAIN)).not.toContain(id); // still a draft

    await ok(adminReq(writer, 'POST', `/reviews/${id}/publish`));
    expect(await ids(KEY_MAIN)).toContain(id);
    expect(await ids(KEY_P1)).not.toContain(id); // not mapped there
    expect((await body('/reviews/summary', KEY_MAIN)).data.count).toBe(SEED_REVIEWS.length + 1);
    expect((await body('/reviews/summary', KEY_P1)).data.count).toBe(SEED_REVIEWS.length);
  });

  it('project is the Work item’s headline, only while that item is live', async () => {
    const mine = async () => (await list(KEY_MAIN)).find((r) => r.id === id)!;
    expect((await mine()).project).toBeNull(); // the Work item is a draft
    await ok(
      adminReq(writer, 'PATCH', `/work/${workId}`, {
        headline: 'AI support chatbot',
        // a live Work card needs its picture; no detail page keeps the test small
        visualKind: 'image',
        visualSrc: 'https://res.cloudinary.com/demo/image/upload/qa.png',
        visualAlt: 'QA screen',
        hasPage: false,
      }),
    );
    await ok(adminReq(writer, 'POST', `/work/${workId}/publish`));
    expect(await mine()).toMatchObject({ project: 'AI support chatbot', tone: 't', color: '#0B8F6E' });
    // a Work change refreshes the reviews of the websites that show such a review
    expect(await Revalidation.collect('WORK', workId)).toMatchObject({
      siteIds: expect.arrayContaining([mainId]),
      tags: expect.arrayContaining(['reviews']),
    });
    const admin = await ok(adminReq(writer, 'GET', '/reviews?q=chatbot'));
    expect(admin.data.map((r: { id: string; project: string }) => [r.id, r.project])).toContainEqual([
      id,
      'AI support chatbot',
    ]);
  });

  it('Mappings set the order and featured on one website', async () => {
    await ok(
      adminReq(admin, 'POST', '/mappings', {
        siteId: mainId,
        entityType: 'REVIEW',
        entityId: id,
        displayOrder: 0,
        isFeatured: true,
      }),
      201,
    );
    expect((await list(KEY_MAIN))[0]).toMatchObject({ id, featured: true });
  });

  it('edits show at once; no colour = the website picks; unpublish hides it', async () => {
    await ok(adminReq(writer, 'PATCH', `/reviews/${id}`, { quote: 'Even better work.', color: '' }));
    expect((await list(KEY_MAIN)).find((r) => r.id === id)).toMatchObject({
      quote: 'Even better work.',
      color: null,
      tone: null,
    });
    await ok(adminReq(writer, 'POST', `/reviews/${id}/unpublish`));
    expect((await list(KEY_MAIN)).map((r) => r.id)).not.toContain(id);
    expect((await body('/reviews/summary', KEY_MAIN)).data.count).toBe(SEED_REVIEWS.length);
  });

  it('a change refreshes the "reviews" tag on the websites that show it', async () => {
    expect(await Revalidation.collect('REVIEW', id)).toEqual({ siteIds: [mainId], tags: ['reviews'] });
  });

  it('bad input → 400, an unknown Work item → 409', async () => {
    const base = { name: `${QA} bad`, quote: 'Q', rating: 5 };
    const post = (b: object) => adminReq(writer, 'POST', '/reviews', { ...base, ...b });
    for (const bad of [
      { rating: 0 },
      { rating: 6 },
      { rating: 4.5 },
      { avatarUrl: 'http://x.example/a.png' },
      { avatarUrl: 'javascript:alert(1)' },
      { avatarUrl: '//evil.example/a.png' },
      { color: 'purple' },
      { color: '#12345' },
      { workId: 'not-a-uuid' },
      { name: '' },
    ])
      expect((await post(bad)).status, JSON.stringify(bad)).toBe(400);
    expect((await post({ workId: '6f1c9a4e-2b7d-4c1a-9e3f-1a2b3c4d5e6f' })).status).toBe(409);
    expect((await adminReq(writer, 'PATCH', `/reviews/${id}`, {})).status).toBe(400);
  });

  it('content writers and super admins only', async () => {
    const leads = await loginAs('leads@exprovia.test');
    expect((await adminReq(leads, 'GET', '/reviews')).status).toBe(403);
    expect((await adminReq(writer, 'GET', '/reviews')).status).toBe(200);
    expect((await adminReq(admin, 'GET', '/reviews')).status).toBe(200);
  });

  it('no site key → 401; delete removes it and its website rows', async () => {
    expect((await publicGet('/reviews')).status).toBe(401);
    await ok(adminReq(writer, 'DELETE', `/reviews/${id}`));
    expect((await adminReq(writer, 'GET', `/reviews/${id}`)).status).toBe(404);
    expect((await Revalidation.collect('REVIEW', id)).siteIds).toEqual([]);
  });
});
