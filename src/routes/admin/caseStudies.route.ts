import { Hono } from 'hono';
import { and, count, eq, ilike, or } from 'drizzle-orm';
import { db } from '../../config/db';
import {
  caseStudies,
  caseStudyBlockItems,
  caseStudyBlocks,
  caseStudyHeroFacts,
  caseStudyMetrics,
  caseStudyPhases,
  caseStudySections,
  caseStudySlides,
  type CaseStudy,
} from '../../db/schema';
import { AppError, notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { likePattern } from '../../lib/pagination';
import { keyOf, keysetPage, keysOf } from '../../lib/keyset';
import { requireRole } from '../../middlewares/rbac';
import { idParam } from '../../validators/common.validator';
import { siteIdsSchema } from '../../validators/service.validator';
import {
  caseStudiesListQuery,
  createCaseStudySchema,
  heroFactsSchema,
  metricsSchema,
  patchCaseStudySchema,
  roadmapSchema,
  slidesSchema,
} from '../../validators/caseStudy.validator';
import { loadCaseStudy, roadmapOut } from '../../services/caseStudyPage.service';
import { toRows } from '../../services/caseStudyRows.service';
import { deleteMappings, unfeature } from '../../services/entity.service';
import { mappedSiteIds, setSites } from '../../services/siteAccess.service';
import { Revalidation } from '../../services/revalidation.service';
import { uniqueOr409 } from '../../services/solutionAdmin.service';
import type { AppEnv } from '../../types';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const r = new Hono<AppEnv>();
r.use('*', requireRole('CONTENT_WRITER'));

const SLUG_TAKEN = 'Another case study already uses this slug. Pick another one.';

// ───────── Helpers ─────────

async function current(id: string) {
  const [row] = await db.select().from(caseStudies).where(eq(caseStudies.id, id));
  if (!row) throw notFound('Case study');
  return row;
}

/**
 * One tab's save: the change and updated_at in one transaction. The websites that show it refresh,
 * collected before and after (a new slug sends both the old and the new page's tag).
 */
async function saveTab(id: string, reason: string, change: (tx: Tx) => Promise<unknown>) {
  await current(id);
  const before = await Revalidation.collect('CASE_STUDY', id);
  const result = await db.transaction(async (tx) => {
    const out = await change(tx);
    await tx.update(caseStudies).set({ updatedAt: new Date() }).where(eq(caseStudies.id, id));
    return out;
  });
  Revalidation.dispatch(Revalidation.merge(before, await Revalidation.collect('CASE_STUDY', id)), reason);
  return result;
}

/** What is still missing before the page can go live */
async function missingForPublish(cs: CaseStudy) {
  const [sections] = await db
    .select({ n: count() })
    .from(caseStudySections)
    .where(eq(caseStudySections.caseStudyId, cs.id));
  return [
    ...(cs.coverUrl ? [] : ['Cover picture']),
    ...(cs.coverAlt ? [] : ['Cover alt text']),
    ...(cs.heroHeadline ? [] : ['Page headline (H1)']),
    ...(Number(sections?.n ?? 0) ? [] : ['At least one phase with a section']),
  ];
}

// ───────── List, create, read ─────────

// GET /admin/case-studies?q=&status=&page=&limit= — last changed first; each row has its siteIds
r.get('/', validate('query', caseStudiesListQuery), async (c) => {
  const { q, status, cursor, limit } = c.req.valid('query');
  const where = and(
    q
      ? or(
          ilike(caseStudies.client, likePattern(q)),
          ilike(caseStudies.headline, likePattern(q)),
          ilike(caseStudies.slug, likePattern(q)),
        )
      : undefined,
    status ? eq(caseStudies.status, status) : undefined,
  );
  const spec = {
    sig: 'case-studies',
    keys: [
      keyOf(caseStudies.updatedAt, 'desc'),
      keyOf(caseStudies.client, 'asc'),
      keyOf(caseStudies.id, 'asc'),
    ],
  };
  const [page, [total]] = await Promise.all([
    keysetPage(spec, { cursor, limit }, (p) =>
      db
        .select({
          __key: keysOf(spec),
          id: caseStudies.id,
          slug: caseStudies.slug,
          client: caseStudies.client,
          headline: caseStudies.headline,
          status: caseStudies.status,
          demo: caseStudies.demo,
          updatedAt: caseStudies.updatedAt,
          siteIds: mappedSiteIds('CASE_STUDY', caseStudies.id),
        })
        .from(caseStudies)
        .where(and(where, p.where))
        .orderBy(...p.orderBy)
        .limit(p.limit),
    ),
    db.select({ total: count() }).from(caseStudies).where(where),
  ]);
  return c.json({
    success: true,
    data: page.data,
    meta: { limit, total: Number(total?.total ?? 0), ...page.cursors },
  });
});

// POST /admin/case-studies { slug, client, headline, summary } — a draft, on no website yet
r.post('/', validate('json', createCaseStudySchema), async (c) => {
  const body = c.req.valid('json');
  const [row] = await uniqueOr409(SLUG_TAKEN, () => db.insert(caseStudies).values(body).returning());
  return c.json({ success: true, data: row }, 201);
});

// GET /admin/case-studies/:id — every tab: main fields, metrics, hero facts, slides, the roadmap, siteIds
r.get('/:id', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const cs = await loadCaseStudy(id);
  if (!cs) throw notFound('Case study');
  const [sites] = await db
    .select({ siteIds: mappedSiteIds('CASE_STUDY', caseStudies.id) })
    .from(caseStudies)
    .where(eq(caseStudies.id, id));
  const { metrics, heroFacts, slides, phases, ...rest } = cs;
  return c.json({
    success: true,
    data: {
      ...rest,
      metrics: metrics.map((x) => ({ value: x.value, label: x.label, detail: x.detail })),
      heroFacts: heroFacts.map((x) => ({ label: x.label, value: x.value })),
      slides: slides.map((x) => ({ src: x.src, alt: x.alt, title: x.title, caption: x.caption })),
      phases: roadmapOut(phases),
      siteIds: sites?.siteIds ?? [],
    },
  });
});

// ───────── Basic, hero, showcase fields (one PATCH) ─────────

r.patch('/:id', validate('param', idParam), validate('json', patchCaseStudySchema), async (c) => {
  const { id } = c.req.valid('param');
  const patch = c.req.valid('json');
  const row = await saveTab(id, 'case_study.save', async (tx) => {
    const [saved] = await uniqueOr409(SLUG_TAKEN, () =>
      tx.update(caseStudies).set(patch).where(eq(caseStudies.id, id)).returning(),
    );
    return saved;
  });
  return c.json({ success: true, data: row });
});

// ───────── Lists: metrics, hero facts, slides (each saved as a whole, in order) ─────────

r.put('/:id/metrics', validate('param', idParam), validate('json', metricsSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { items } = c.req.valid('json');
  await saveTab(id, 'case_study.metrics', async (tx) => {
    await tx.delete(caseStudyMetrics).where(eq(caseStudyMetrics.caseStudyId, id));
    if (items.length)
      await tx
        .insert(caseStudyMetrics)
        .values(items.map((x, position) => ({ caseStudyId: id, position, ...x })));
  });
  return c.json({ success: true, data: { saved: items.length } });
});

r.put('/:id/hero-facts', validate('param', idParam), validate('json', heroFactsSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { items } = c.req.valid('json');
  await saveTab(id, 'case_study.hero_facts', async (tx) => {
    await tx.delete(caseStudyHeroFacts).where(eq(caseStudyHeroFacts.caseStudyId, id));
    if (items.length)
      await tx
        .insert(caseStudyHeroFacts)
        .values(items.map((x, position) => ({ caseStudyId: id, position, ...x })));
  });
  return c.json({ success: true, data: { saved: items.length } });
});

r.put('/:id/slides', validate('param', idParam), validate('json', slidesSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { items } = c.req.valid('json');
  await saveTab(id, 'case_study.slides', async (tx) => {
    await tx.delete(caseStudySlides).where(eq(caseStudySlides.caseStudyId, id));
    if (items.length)
      await tx
        .insert(caseStudySlides)
        .values(items.map((x, position) => ({ caseStudyId: id, position, ...x })));
  });
  return c.json({ success: true, data: { saved: items.length } });
});

// ───────── Roadmap: phases → sections → blocks → items, the whole tree at once ─────────

// PUT /admin/case-studies/:id/roadmap { phases } — checked by zod first; then old rows out, new rows in
r.put('/:id/roadmap', validate('param', idParam), validate('json', roadmapSchema), async (c) => {
  const { id } = c.req.valid('param');
  const rows = toRows(id, c.req.valid('json'));
  await saveTab(id, 'case_study.roadmap', async (tx) => {
    // phases cascade to sections, blocks and items
    await tx.delete(caseStudyPhases).where(eq(caseStudyPhases.caseStudyId, id));
    if (rows.phases.length) await tx.insert(caseStudyPhases).values(rows.phases);
    if (rows.sections.length) await tx.insert(caseStudySections).values(rows.sections);
    if (rows.blocks.length) await tx.insert(caseStudyBlocks).values(rows.blocks);
    if (rows.items.length) await tx.insert(caseStudyBlockItems).values(rows.items);
  });
  return c.json({
    success: true,
    data: { phases: rows.phases.length, sections: rows.sections.length, blocks: rows.blocks.length },
  });
});

// ───────── Websites ─────────

r.get('/:id/sites', validate('param', idParam), async (c) => {
  const [row] = await db
    .select({ siteIds: mappedSiteIds('CASE_STUDY', caseStudies.id) })
    .from(caseStudies)
    .where(eq(caseStudies.id, c.req.valid('param').id));
  if (!row) throw notFound('Case study');
  return c.json({ success: true, data: row });
});

// PUT /admin/case-studies/:id/sites { siteIds } — the old and the new websites refresh
r.put('/:id/sites', validate('param', idParam), validate('json', siteIdsSchema), async (c) => {
  const { id } = c.req.valid('param');
  await current(id);
  const before = await Revalidation.collect('CASE_STUDY', id);
  const { after } = await setSites('CASE_STUDY', id, c.req.valid('json').siteIds);
  Revalidation.dispatch(
    Revalidation.merge(before, await Revalidation.collect('CASE_STUDY', id)),
    'case_study.sites',
  );
  return c.json({ success: true, data: { siteIds: after } });
});

// ───────── Publish, unpublish, delete ─────────

r.post('/:id/publish', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const cs = await current(id);
  const missing = await missingForPublish(cs);
  if (missing.length)
    throw new AppError(400, 'PUBLISH_INCOMPLETE', `Fill these in before publishing: ${missing.join(', ')}`, {
      missing,
    });
  const [row] = await db
    .update(caseStudies)
    .set({ status: 'published', publishedAt: cs.publishedAt ?? new Date(), updatedAt: new Date() })
    .where(eq(caseStudies.id, id))
    .returning();
  Revalidation.dispatch(await Revalidation.collect('CASE_STUDY', id), 'case_study.publish');
  return c.json({ success: true, data: row });
});

r.post('/:id/unpublish', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  await current(id);
  const row = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(caseStudies)
      .set({ status: 'draft', updatedAt: new Date() })
      .where(eq(caseStudies.id, id))
      .returning();
    // offline: it gives up its Featured and home page places on every website
    await unfeature(tx, 'CASE_STUDY', id);
    return updated;
  });
  Revalidation.dispatch(await Revalidation.collect('CASE_STUDY', id), 'case_study.unpublish');
  return c.json({ success: true, data: row });
});

// DELETE /admin/case-studies/:id — the case study, its rows and its website rows together
r.delete('/:id', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const target = await Revalidation.collect('CASE_STUDY', id); // before the delete
  const deleted = await db.transaction(async (tx) => {
    await deleteMappings(tx, 'CASE_STUDY', [id]);
    const [row] = await tx
      .delete(caseStudies)
      .where(eq(caseStudies.id, id))
      .returning({ id: caseStudies.id });
    return row;
  });
  if (!deleted) throw notFound('Case study');
  Revalidation.dispatch(target, 'case_study.delete');
  return c.json({ success: true, data: { deleted: true } });
});

export default r;
