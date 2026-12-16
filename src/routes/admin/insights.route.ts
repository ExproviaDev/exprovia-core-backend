import { Hono } from 'hono';
import { and, count, eq, ilike, inArray } from 'drizzle-orm';
import { db } from '../../config/db';
import {
  insightBlocks,
  insightCategories,
  insightFaqs,
  insightRelated,
  insightTableRows,
  insights,
  type Insight,
} from '../../db/schema';
import { AppError, badRequest, notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { likePattern } from '../../lib/pagination';
import { keyOf, keysetPage, keysOf } from '../../lib/keyset';
import { requireRole } from '../../middlewares/rbac';
import { idParam } from '../../validators/common.validator';
import { siteIdsSchema } from '../../validators/service.validator';
import {
  createInsightSchema,
  insightBlocksSchema,
  insightFaqsSchema,
  insightRelatedSchema,
  insightsListQuery,
  patchInsightSchema,
  type InsightBlockInput,
} from '../../validators/insight.validator';
import { deleteMappings, unfeature } from '../../services/entity.service';
import { mappedSiteIds, setSites } from '../../services/siteAccess.service';
import { Revalidation } from '../../services/revalidation.service';
import { uniqueOr409 } from '../../services/solutionAdmin.service';
import type { AppEnv } from '../../types';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const r = new Hono<AppEnv>();
r.use('*', requireRole('CONTENT_WRITER'));

const SLUG_TAKEN = 'Another article already uses this slug. Pick another one.';
const today = () => new Date().toISOString().slice(0, 10);

// ───────── Helpers ─────────

async function current(id: string) {
  const [row] = await db.select().from(insights).where(eq(insights.id, id));
  if (!row) throw notFound('Article');
  return row;
}

async function assertCategory(categoryId: string) {
  const [row] = await db
    .select({ id: insightCategories.id })
    .from(insightCategories)
    .where(eq(insightCategories.id, categoryId));
  if (!row) throw badRequest('This category does not exist');
}

/**
 * One tab's save: the change and updated_at in one transaction. Only a published article's
 * website pages need a refresh (a draft is not on any page yet).
 */
async function saveTab(id: string, reason: string, change: (tx: Tx) => Promise<void>) {
  const { status } = await current(id);
  await db.transaction(async (tx) => {
    await change(tx);
    await tx.update(insights).set({ updatedAt: new Date() }).where(eq(insights.id, id));
  });
  if (status === 'published') Revalidation.dispatch(await Revalidation.collectInsight(id), reason);
}

/** A block's own columns; every other column stays null */
function blockValues(b: Exclude<InsightBlockInput, { type: 'table' }>) {
  switch (b.type) {
    case 'heading':
      return { level: b.level, anchor: b.anchor ?? null, text: b.text };
    case 'paragraph':
      return { text: b.text };
    case 'list':
      return { ordered: b.ordered, items: b.items };
    case 'callout':
      return { title: b.title ?? null, text: b.text };
    case 'quote':
      return { text: b.text, cite: b.cite ?? null };
    case 'image':
      return { imageUrl: b.imageUrl, imageAlt: b.imageAlt, caption: b.caption ?? null };
    case 'code':
      return { language: b.language ?? null, code: b.code };
  }
}

/** What is still missing before the article can go live */
async function missingForPublish(a: Insight) {
  const blocks = await db
    .select({ type: insightBlocks.type, imageAlt: insightBlocks.imageAlt })
    .from(insightBlocks)
    .where(eq(insightBlocks.insightId, a.id));
  return [
    ...(a.coverUrl ? [] : ['Cover picture']),
    ...(a.coverAlt ? [] : ['Cover alt text']),
    ...(blocks.length ? [] : ['At least one body block']),
    ...(blocks.some((b) => b.type === 'image' && !b.imageAlt?.trim()) ? ['Alt text on every image'] : []),
  ];
}

// ───────── List, create, read ─────────

// GET /admin/insights?q=&categoryId=&status=&page=&limit= — last changed first; each row has its siteIds
r.get('/', validate('query', insightsListQuery), async (c) => {
  const { q, categoryId, status, cursor, limit } = c.req.valid('query');
  const where = and(
    q ? ilike(insights.title, likePattern(q)) : undefined,
    categoryId ? eq(insights.categoryId, categoryId) : undefined,
    status ? eq(insights.status, status) : undefined,
  );
  const spec = {
    sig: 'insights',
    keys: [keyOf(insights.updatedAt, 'desc'), keyOf(insights.title, 'asc'), keyOf(insights.id, 'asc')],
  };
  const [page, [total]] = await Promise.all([
    keysetPage(spec, { cursor, limit }, (p) =>
      db
        .select({
          __key: keysOf(spec),
          id: insights.id,
          slug: insights.slug,
          title: insights.title,
          status: insights.status,
          categoryId: insights.categoryId,
          category: insightCategories.label,
          publishedAt: insights.publishedAt,
          updatedAt: insights.updatedAt,
          siteIds: mappedSiteIds('INSIGHT', insights.id),
        })
        .from(insights)
        .innerJoin(insightCategories, eq(insights.categoryId, insightCategories.id))
        .where(and(where, p.where))
        .orderBy(...p.orderBy)
        .limit(p.limit),
    ),
    db.select({ total: count() }).from(insights).where(where),
  ]);
  return c.json({
    success: true,
    data: page.data,
    meta: { limit, total: Number(total?.total ?? 0), ...page.cursors },
  });
});

// POST /admin/insights { title, slug, excerpt, categoryId } — a draft, on no website yet
r.post('/', validate('json', createInsightSchema), async (c) => {
  const body = c.req.valid('json');
  await assertCategory(body.categoryId);
  const [row] = await uniqueOr409(SLUG_TAKEN, () => db.insert(insights).values(body).returning());
  return c.json({ success: true, data: row }, 201);
});

// GET /admin/insights/:id — everything the editor needs, every tab (related: { id, slug, title, status })
r.get('/:id', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const a = await db.query.insights.findFirst({
    where: eq(insights.id, id),
    with: {
      blocks: {
        orderBy: (b, { asc }) => [asc(b.position)],
        with: { rows: { orderBy: (x, { asc }) => [asc(x.position)] } },
      },
      faqs: { orderBy: (f, { asc }) => [asc(f.position)] },
      related: {
        orderBy: (x, { asc }) => [asc(x.position)],
        with: { related: { columns: { id: true, slug: true, title: true, status: true } } },
      },
    },
  });
  if (!a) throw notFound('Article');
  const [sites] = await db
    .select({ siteIds: mappedSiteIds('INSIGHT', insights.id) })
    .from(insights)
    .where(eq(insights.id, id));
  const { related, faqs, blocks, ...rest } = a;
  return c.json({
    success: true,
    data: {
      ...rest,
      blocks: blocks.map(({ rows, ...b }) => ({
        ...b,
        rows: rows.map((x) => ({ isHeader: x.isHeader, cells: x.cells })),
      })),
      faqs: faqs.map((f) => ({ question: f.question, answer: f.answer })),
      related: related.map((x) => x.related),
      siteIds: sites?.siteIds ?? [],
    },
  });
});

// ───────── Basic, cover, SEO (one PATCH) ─────────

r.patch('/:id', validate('param', idParam), validate('json', patchInsightSchema), async (c) => {
  const { id } = c.req.valid('param');
  const patch = c.req.valid('json');
  const before = await current(id);
  if (patch.categoryId) await assertCategory(patch.categoryId);
  const target = await Revalidation.collectInsight(id);
  const [row] = await uniqueOr409(SLUG_TAKEN, () =>
    db
      .update(insights)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(insights.id, id))
      .returning(),
  );
  // before and after: a new slug refreshes both the old and the new page
  if (before.status === 'published')
    Revalidation.dispatch(Revalidation.merge(target, await Revalidation.collectInsight(id)), 'insight.save');
  return c.json({ success: true, data: row });
});

// POST /admin/insights/:id/mark-updated — "Updated on" = today
r.post('/:id/mark-updated', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const { status } = await current(id);
  const [row] = await db
    .update(insights)
    .set({ contentUpdatedAt: today(), updatedAt: new Date() })
    .where(eq(insights.id, id))
    .returning();
  if (status === 'published')
    Revalidation.dispatch(await Revalidation.collectInsight(id), 'insight.mark-updated');
  return c.json({ success: true, data: row });
});

// ───────── Body, FAQ, related ─────────

// PUT /admin/insights/:id/blocks { blocks } — the whole body at once: old blocks out, new ones in order
r.put('/:id/blocks', validate('param', idParam), validate('json', insightBlocksSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { blocks } = c.req.valid('json');
  await saveTab(id, 'insight.blocks', async (tx) => {
    await tx.delete(insightBlocks).where(eq(insightBlocks.insightId, id));
    for (const [position, b] of blocks.entries()) {
      const values = b.type === 'table' ? {} : blockValues(b);
      const [saved] = await tx
        .insert(insightBlocks)
        .values({ insightId: id, position, type: b.type, ...values })
        .returning({ id: insightBlocks.id });
      if (b.type === 'table')
        await tx
          .insert(insightTableRows)
          .values(
            b.rows.map((x, i) => ({ blockId: saved!.id, position: i, isHeader: x.isHeader, cells: x.cells })),
          );
    }
  });
  return c.json({ success: true, data: { saved: blocks.length } });
});

// PUT /admin/insights/:id/faqs { items }
r.put('/:id/faqs', validate('param', idParam), validate('json', insightFaqsSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { items } = c.req.valid('json');
  await saveTab(id, 'insight.faqs', async (tx) => {
    await tx.delete(insightFaqs).where(eq(insightFaqs.insightId, id));
    if (items.length)
      await tx.insert(insightFaqs).values(items.map((x, position) => ({ insightId: id, position, ...x })));
  });
  return c.json({ success: true, data: { saved: items.length } });
});

// PUT /admin/insights/:id/related { insightIds } — at most 3 other articles, in order
r.put('/:id/related', validate('param', idParam), validate('json', insightRelatedSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { insightIds } = c.req.valid('json');
  if (insightIds.includes(id)) throw badRequest('An article cannot be related to itself');
  if (insightIds.length) {
    const found = await db.select({ id: insights.id }).from(insights).where(inArray(insights.id, insightIds));
    if (found.length !== insightIds.length) throw badRequest('One of these articles does not exist');
  }
  await saveTab(id, 'insight.related', async (tx) => {
    await tx.delete(insightRelated).where(eq(insightRelated.insightId, id));
    if (insightIds.length)
      await tx
        .insert(insightRelated)
        .values(insightIds.map((relatedId, position) => ({ insightId: id, relatedId, position })));
  });
  return c.json({ success: true, data: { insightIds } });
});

// ───────── Websites ─────────

// GET /admin/insights/:id/sites — the websites that show it
r.get('/:id/sites', validate('param', idParam), async (c) => {
  const [row] = await db
    .select({ siteIds: mappedSiteIds('INSIGHT', insights.id) })
    .from(insights)
    .where(eq(insights.id, c.req.valid('param').id));
  if (!row) throw notFound('Article');
  return c.json({ success: true, data: row });
});

// PUT /admin/insights/:id/sites { siteIds } — the old and the new websites refresh
r.put('/:id/sites', validate('param', idParam), validate('json', siteIdsSchema), async (c) => {
  const { id } = c.req.valid('param');
  await current(id);
  const before = await Revalidation.collectInsight(id);
  const { after } = await setSites('INSIGHT', id, c.req.valid('json').siteIds);
  Revalidation.dispatch(Revalidation.merge(before, await Revalidation.collectInsight(id)), 'insight.sites');
  return c.json({ success: true, data: { siteIds: after } });
});

// ───────── Publish, unpublish, delete ─────────

r.post('/:id/publish', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const a = await current(id);
  const missing = await missingForPublish(a);
  if (missing.length)
    throw new AppError(400, 'PUBLISH_INCOMPLETE', `Fill these in before publishing: ${missing.join(', ')}`, {
      missing,
    });
  const [row] = await db
    .update(insights)
    .set({ status: 'published', publishedAt: a.publishedAt ?? today(), updatedAt: new Date() })
    .where(eq(insights.id, id))
    .returning();
  Revalidation.dispatch(await Revalidation.collectInsight(id), 'insight.publish');
  return c.json({ success: true, data: row });
});

// Unpublishing also takes the article off every website's home page and Editor's pick (Mappings), so it
// no longer holds one of those places; the admin does not have to switch it off by hand.
r.post('/:id/unpublish', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  await current(id);
  const row = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(insights)
      .set({ status: 'draft', updatedAt: new Date() })
      .where(eq(insights.id, id))
      .returning();
    await unfeature(tx, 'INSIGHT', id);
    return updated;
  });
  Revalidation.dispatch(await Revalidation.collectInsight(id), 'insight.unpublish');
  return c.json({ success: true, data: row });
});

// DELETE /admin/insights/:id — the article and its website rows together
r.delete('/:id', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const target = await Revalidation.collectInsight(id);
  const deleted = await db.transaction(async (tx) => {
    await deleteMappings(tx, 'INSIGHT', [id]);
    const [row] = await tx.delete(insights).where(eq(insights.id, id)).returning({ id: insights.id });
    return row;
  });
  if (!deleted) throw notFound('Article');
  Revalidation.dispatch(target, 'insight.delete');
  return c.json({ success: true, data: { deleted: true } });
});

export default r;
