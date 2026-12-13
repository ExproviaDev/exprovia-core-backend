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
 * sends exactly these fields. null means "not provided".
 */
const reviewSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    project: z.string().min(1).nullable(),
    quote: z.string().min(1),
    rating: z.number().int().min(1).max(5),
    avatarUrl: z
      .string()
      .regex(/^\/(?!\/)|^https:\/\//)
      .nullable(),
    tone: z.enum(['p', 's', 't']).nullable(),
    featured: z.boolean(),
  })
  .strict();

const body = async (path: string, key: string) => (await publicGet(path, key)).json();
const ok = async (res: Response | Promise<Response>, status = 200) => {
  const r = await res;
  expect(r.status, await r.clone().text()).toBe(status);
  return r.json();
};
const QA = 'qa-review-';

describe('reviews', () => {
  let writer: string;
  let admin: string;
  let mainId: string;
  let id: string;

  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
    admin = await loginAs('admin@exprovia.test');
    const [main] = await db.select({ id: sites.id }).from(sites).where(eq(sites.slug, 'exprovia-main'));
    mainId = main!.id;
  });
  afterAll(async () => {
    for (const r of await db
      .select({ id: reviews.id })
      .from(reviews)
      .where(like(reviews.slug, `${QA}%`)))
      await adminReq(admin, 'DELETE', `/reviews/${r.id}`);
  });

  it('the seeded reviews come back in the website shape, in Mappings order, the first featured', async () => {
    const res = await body('/reviews', KEY_MAIN);
    for (const r of res.data) expect(reviewSchema.safeParse(r).error).toBeUndefined();
    expect(res.data.map((r: { id: string }) => r.id)).toEqual(SEED_REVIEWS.map((r) => r.slug));
    expect(res.data.map((r: { featured: boolean }) => r.featured)).toEqual([true, false, false]);
  });

  it('the summary is the average and count of the reviews this site shows', async () => {
    const ratings = SEED_REVIEWS.map((r) => r.rating);
    const average = Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10;
    expect((await body('/reviews/summary', KEY_MAIN)).data).toEqual({ average, count: ratings.length });
  });

  it('a new review is a draft on no website, then shows only where it is mapped and live', async () => {
    const created = await ok(
      adminReq(writer, 'POST', '/reviews', {
        slug: `${QA}one`,
        name: 'QA Reviewer',
        project: '',
        quote: 'Great work.',
        rating: 3,
        avatarUrl: 'https://res.cloudinary.com/demo/image/upload/qa.png',
      }),
      201,
    );
    id = created.data.id;
    expect(created.data).toMatchObject({ status: 'draft', project: null, tone: null, siteIds: [] });

    await ok(adminReq(writer, 'PUT', `/reviews/${id}/sites`, { siteIds: [mainId] }));
    const ids = async (key: string) => (await body('/reviews', key)).data.map((r: { id: string }) => r.id);
    expect(await ids(KEY_MAIN)).not.toContain(`${QA}one`); // still a draft

    await ok(adminReq(writer, 'POST', `/reviews/${id}/publish`));
    expect(await ids(KEY_MAIN)).toContain(`${QA}one`);
    expect(await ids(KEY_P1)).not.toContain(`${QA}one`); // not mapped there
    const mainSummary = (await body('/reviews/summary', KEY_MAIN)).data;
    expect(mainSummary.count).toBe(SEED_REVIEWS.length + 1);
    expect((await body('/reviews/summary', KEY_P1)).data.count).toBe(SEED_REVIEWS.length);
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
    const first = (await body('/reviews', KEY_MAIN)).data[0];
    expect(first).toMatchObject({ id: `${QA}one`, featured: true, project: null, tone: null });
  });

  it('edits show at once; unpublish hides it', async () => {
    await ok(adminReq(writer, 'PATCH', `/reviews/${id}`, { quote: 'Even better work.', tone: 's' }));
    const mine = (await body('/reviews', KEY_MAIN)).data.find((r: { id: string }) => r.id === `${QA}one`);
    expect(mine).toMatchObject({ quote: 'Even better work.', tone: 's' });
    await ok(adminReq(writer, 'POST', `/reviews/${id}/unpublish`));
    expect((await body('/reviews', KEY_MAIN)).data.map((r: { id: string }) => r.id)).not.toContain(
      `${QA}one`,
    );
    expect((await body('/reviews/summary', KEY_MAIN)).data.count).toBe(SEED_REVIEWS.length);
  });

  it('a change refreshes the "reviews" tag on the websites that show it', async () => {
    const target = await Revalidation.collect('REVIEW', id);
    expect(target).toEqual({ siteIds: [mainId], tags: ['reviews'] });
  });

  it('bad input → 400, a taken slug → 409', async () => {
    const base = { slug: `${QA}bad`, name: 'X', quote: 'Q', rating: 5 };
    const post = (b: object) => adminReq(writer, 'POST', '/reviews', { ...base, ...b });
    for (const bad of [
      { rating: 0 },
      { rating: 6 },
      { rating: 4.5 },
      { avatarUrl: 'http://x.example/a.png' },
      { avatarUrl: 'javascript:alert(1)' },
      { avatarUrl: '//evil.example/a.png' },
      { tone: 'x' },
      { name: '' },
      { slug: 'Not A Slug' },
    ])
      expect((await post(bad)).status, JSON.stringify(bad)).toBe(400);
    expect((await post({ slug: `${QA}one` })).status).toBe(409);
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
