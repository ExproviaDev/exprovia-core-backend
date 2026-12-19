import { Hono } from 'hono';
import type { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db } from '../../config/db';
import { careerPages, sites } from '../../db/schema';
import { AppError, notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { requireRole } from '../../middlewares/rbac';
import { refreshCareerPage } from '../../services/careerRevalidation';
import { ensurePage, pageForAdmin, replacePageList } from '../../services/careerPage.service';
import {
  imageProblem,
  PAGE_LIST_BODY,
  pageListParam,
  pageSchema,
  siteIdParam,
  type PageListItems,
} from '../../validators/careerPage.validator';
import type { AppEnv } from '../../types';

// The careers page of one website (/careers and the headings of every job page): HR and super admins
const r = new Hono<AppEnv>();
r.use('*', requireRole('HR'));

/** 400 VALIDATION_ERROR on one field, the way validate() reports it */
export const fieldError = (path: string, message: string) =>
  new AppError(400, 'VALIDATION_ERROR', message, [{ path, message }]);

/** A body checked by a schema picked from the URL (not validate()): the same 400 */
export function parseBody(schema: z.ZodType, body: unknown): unknown {
  const parsed = schema.safeParse(body);
  if (parsed.success) return parsed.data;
  throw new AppError(
    400,
    'VALIDATION_ERROR',
    'Invalid request data',
    parsed.error.issues.map((i) => ({ path: i.path.map(String).join('.'), message: i.message })),
  );
}

export async function assertSite(siteId: string) {
  const [site] = await db.select({ id: sites.id }).from(sites).where(eq(sites.id, siteId));
  if (!site) throw notFound('Website');
}

// GET /admin/careers/page/:siteId — its fields and lists; an unsaved page comes with empty texts (saved: false)
r.get('/:siteId', validate('param', siteIdParam), async (c) => {
  const { siteId } = c.req.valid('param');
  await assertSite(siteId);
  return c.json({ success: true, data: await pageForAdmin(siteId) });
});

// PATCH /admin/careers/page/:siteId — only the fields sent; makes the page if it did not exist
r.patch('/:siteId', validate('param', siteIdParam), validate('json', pageSchema), async (c) => {
  const { siteId } = c.req.valid('param');
  const body = c.req.valid('json');
  await assertSite(siteId);
  const [now] = await db.select().from(careerPages).where(eq(careerPages.siteId, siteId));
  // the why picture: width and height together, and the spec's shape and size (with what is saved)
  const w = 'whyImageWidth' in body ? body.whyImageWidth : now?.whyImageWidth;
  const h = 'whyImageHeight' in body ? body.whyImageHeight : now?.whyImageHeight;
  if ((w == null) !== (h == null))
    throw fieldError('whyImageHeight', 'Give both the width and the height, or neither');
  if (w != null && h != null) {
    const problem = imageProblem('why', w, h);
    if (problem) throw fieldError('whyImageWidth', problem);
  }
  const values = { ...body, updatedBy: c.get('user').id, updatedAt: new Date() };
  await db
    .insert(careerPages)
    .values({ siteId, ...values })
    .onConflictDoUpdate({ target: careerPages.siteId, set: values });
  await refreshCareerPage(siteId, 'career-page.update');
  return c.json({ success: true, data: await pageForAdmin(siteId) });
});

// PUT /admin/careers/page/:siteId/lists/:list { items } — the whole list, in this order
r.put('/:siteId/lists/:list', validate('param', pageListParam), async (c) => {
  const { siteId, list } = c.req.valid('param');
  await assertSite(siteId);
  const { items } = parseBody(PAGE_LIST_BODY[list], await c.req.json().catch(() => null)) as {
    items: PageListItems[typeof list];
  };
  await db.transaction(async (tx) => {
    await ensurePage(tx, siteId);
    await replacePageList(tx, siteId, list, items);
    await tx
      .update(careerPages)
      .set({ updatedBy: c.get('user').id, updatedAt: new Date() })
      .where(eq(careerPages.siteId, siteId));
  });
  await refreshCareerPage(siteId, 'career-page.list');
  return c.json({ success: true, data: (await pageForAdmin(siteId)).lists[list] });
});

export default r;
