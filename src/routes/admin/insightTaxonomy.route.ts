import { Hono } from 'hono';
import { asc, count, eq } from 'drizzle-orm';
import { db } from '../../config/db';
import { insightCategories, insights } from '../../db/schema';
import { AppError, badRequest, notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { requireRole } from '../../middlewares/rbac';
import { Revalidation } from '../../services/revalidation.service';
import { uniqueOr409 } from '../../services/solutionAdmin.service';
import { idParam } from '../../validators/common.validator';
import {
  createInsightCategorySchema,
  insightReorderSchema,
  updateInsightCategorySchema,
} from '../../validators/insight.validator';
import type { AppEnv } from '../../types';

/** /admin/insight-categories: global (not per site); the article's website shows its category */
export const insightCategoriesAdmin = new Hono<AppEnv>();
insightCategoriesAdmin.use('*', requireRole('CONTENT_WRITER'));

const SLUG_TAKEN = 'Another category already uses this slug. Pick another one.';

// GET / — in order, each with its number of articles
insightCategoriesAdmin.get('/', async (c) => {
  const rows = await db
    .select({ category: insightCategories, count: count(insights.id) })
    .from(insightCategories)
    .leftJoin(insights, eq(insights.categoryId, insightCategories.id))
    .groupBy(insightCategories.id)
    .orderBy(asc(insightCategories.position), asc(insightCategories.label));
  return c.json({
    success: true,
    data: rows.map(({ category, count: n }) => ({ ...category, articleCount: Number(n) })),
  });
});

// POST / — goes to the end of the list
insightCategoriesAdmin.post('/', validate('json', createInsightCategorySchema), async (c) => {
  const [{ n } = { n: 0 }] = await db.select({ n: count() }).from(insightCategories);
  const [row] = await uniqueOr409(SLUG_TAKEN, () =>
    db
      .insert(insightCategories)
      .values({ ...c.req.valid('json'), position: Number(n) })
      .returning(),
  );
  Revalidation.dispatch(await Revalidation.collectInsightCategory(row!.id), 'insight-category.create');
  return c.json({ success: true, data: row }, 201);
});

insightCategoriesAdmin.patch(
  '/:id',
  validate('param', idParam),
  validate('json', updateInsightCategorySchema),
  async (c) => {
    const { id } = c.req.valid('param');
    const [row] = await uniqueOr409(SLUG_TAKEN, () =>
      db
        .update(insightCategories)
        .set({ ...c.req.valid('json'), updatedAt: new Date() })
        .where(eq(insightCategories.id, id))
        .returning(),
    );
    if (!row) throw notFound('Category');
    Revalidation.dispatch(await Revalidation.collectInsightCategory(id), 'insight-category.update');
    return c.json({ success: true, data: row });
  },
);

// PUT /reorder { ids } — every category once, in the new order
insightCategoriesAdmin.put('/reorder', validate('json', insightReorderSchema), async (c) => {
  const { ids } = c.req.valid('json');
  const rows = await db.select({ id: insightCategories.id }).from(insightCategories);
  const known = new Set(rows.map((x) => x.id));
  if (rows.length !== ids.length || ids.some((id) => !known.has(id)))
    throw badRequest('Send every category exactly once');
  await db.transaction(async (tx) => {
    for (const [position, id] of ids.entries())
      await tx
        .update(insightCategories)
        .set({ position, updatedAt: new Date() })
        .where(eq(insightCategories.id, id));
  });
  Revalidation.dispatch(await Revalidation.collectInsightCategories(), 'insight-category.reorder');
  return c.json({ success: true, data: { ids } });
});

// DELETE /:id — only when no article uses it (409)
insightCategoriesAdmin.delete('/:id', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const [cat] = await db
    .select({ id: insightCategories.id })
    .from(insightCategories)
    .where(eq(insightCategories.id, id));
  if (!cat) throw notFound('Category');
  const [{ n } = { n: 0 }] = await db
    .select({ n: count() })
    .from(insights)
    .where(eq(insights.categoryId, id));
  if (Number(n))
    throw new AppError(
      409,
      'CATEGORY_IN_USE',
      `${n} article${Number(n) === 1 ? ' uses' : 's use'} this category. Move them to another category first.`,
    );
  const target = await Revalidation.collectInsightCategories();
  await db.delete(insightCategories).where(eq(insightCategories.id, id));
  Revalidation.dispatch(target, 'insight-category.delete');
  return c.json({ success: true, data: { deleted: true } });
});
