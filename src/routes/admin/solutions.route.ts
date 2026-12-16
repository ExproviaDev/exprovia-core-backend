import { Hono } from 'hono';
import { and, count, eq, ilike, inArray, max, or, sql } from 'drizzle-orm';
import { db } from '../../config/db';
import {
  services,
  solutionCapabilities,
  solutionChallenges,
  solutionFaqs,
  solutionGroups,
  solutionProcessSteps,
  solutionRelated,
  solutionSections,
  solutionServices,
  solutionStats,
  solutions,
  SOLUTION_SECTION_KEYS,
} from '../../db/schema';
import { AppError, badRequest, notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { likePattern } from '../../lib/pagination';
import { keyOf, keysetPage, keysOf } from '../../lib/keyset';
import { requireRole } from '../../middlewares/rbac';
import { idParam } from '../../validators/common.validator';
import { siteIdsSchema } from '../../validators/service.validator';
import {
  capabilitiesSchema,
  challengesSchema,
  createSolutionSchema,
  relatedSchema,
  solutionFaqsSchema,
  solutionListQuery,
  solutionSectionParam,
  solutionSectionSchema,
  solutionServicesSchema,
  solutionSort,
  solutionStepsSchema,
  STAT_LIMITS,
  statParam,
  statsSchema,
  updateSolutionSchema,
} from '../../validators/solution.validator';
import { deleteMappings, unfeature } from '../../services/entity.service';
import { mappedSiteIds, setSites } from '../../services/siteAccess.service';
import { Revalidation } from '../../services/revalidation.service';
import { uniqueOr409 } from '../../services/solutionAdmin.service';
import {
  buildSolutionPage,
  indexInGroup,
  loadSolution,
  missingForPublish,
  type FullSolution,
} from '../../services/solutionPage.service';
import type { AppEnv } from '../../types';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const r = new Hono<AppEnv>();
r.use('*', requireRole('CONTENT_WRITER'));

const SLUG_TAKEN = 'Another solution already uses this slug. Pick another one.';

// ───────── Helpers ─────────

async function current(id: string) {
  const [row] = await db
    .select({ status: solutions.status, groupId: solutions.groupId, slug: solutions.slug })
    .from(solutions)
    .where(eq(solutions.id, id));
  if (!row) throw notFound('Solution');
  return row;
}

async function assertGroup(groupId: string) {
  const [g] = await db
    .select({ id: solutionGroups.id })
    .from(solutionGroups)
    .where(eq(solutionGroups.id, groupId));
  if (!g) throw badRequest('This group does not exist');
}

/** The next free place at the end of a group */
async function endOfGroup(groupId: string) {
  const [last] = await db
    .select({ v: max(solutions.groupPosition) })
    .from(solutions)
    .where(eq(solutions.groupId, groupId));
  return (last?.v ?? -1) + 1;
}

/**
 * Save one tab: check the solution exists, run the change in a transaction, touch updatedAt
 * (the website's sitemap uses it), then refresh the websites if the page is live.
 */
async function saveTab(id: string, reason: string, change: (tx: Tx) => Promise<void>) {
  const { status } = await current(id);
  await db.transaction(async (tx) => {
    await change(tx);
    await tx.update(solutions).set({ updatedAt: new Date() }).where(eq(solutions.id, id));
  });
  if (status === 'published') Revalidation.dispatch(await Revalidation.collectSolution(id), reason);
}

/** Everything the editor needs, by tab */
function toEditor(s: FullSolution, siteIds: string[]) {
  const sections = Object.fromEntries(
    SOLUTION_SECTION_KEYS.map((key) => {
      const row = s.sections.find((x) => x.sectionKey === key);
      return [
        key,
        {
          enabled: row?.enabled ?? true,
          eyebrow: row?.eyebrow ?? null,
          heading: row?.heading ?? null,
          intro: row?.intro ?? null,
        },
      ];
    }),
  );
  const stats = (block: 'hero' | 'results') =>
    s.stats.filter((x) => x.block === block).map((x) => ({ value: x.value, label: x.label }));
  const {
    group,
    sections: _s,
    stats: _st,
    challenges,
    capabilities,
    processSteps,
    faqs,
    services: svc,
    related,
    ...columns
  } = s;
  return {
    ...columns,
    group: { id: group.id, slug: group.slug, label: group.label },
    sections,
    heroStats: stats('hero'),
    resultStats: stats('results'),
    challenges: challenges.map((c) => ({ title: c.title, description: c.description })),
    capabilities: capabilities.map((c) => ({
      icon: c.icon,
      iconUrl: c.iconUrl,
      title: c.title,
      description: c.description,
    })),
    processSteps: processSteps.map((p) => ({
      title: p.title,
      description: p.description,
      duration: p.duration,
    })),
    faqs: faqs.map((f) => ({ question: f.question, answer: f.answer })),
    services: svc.map((x) => ({ id: x.service.id, slug: x.service.slug, title: x.service.title })),
    related: related.map((x) => ({ id: x.related.id, slug: x.related.slug, name: x.related.name })),
    siteIds,
  };
}

// ───────── List, detail, create, update, delete ─────────

// GET /admin/solutions?q=&groupId=&status=&cursor=&limit=20&sortBy=position
r.get('/', validate('query', solutionListQuery), async (c) => {
  const { cursor, limit, q, groupId, status, sortBy, sortOrder } = c.req.valid('query');
  const where = and(
    q ? or(ilike(solutions.name, likePattern(q)), ilike(solutions.slug, likePattern(q))) : undefined,
    groupId ? eq(solutions.groupId, groupId) : undefined,
    status ? eq(solutions.status, status) : undefined,
  );
  const chosen = solutionSort.spec('solutions', sortBy, sortOrder, solutions.id);
  // by group first, so a page of the list reads like the menu
  const spec = { sig: chosen.sig, keys: [keyOf(solutionGroups.position, 'asc'), ...chosen.keys] };
  const [page, totalRes] = await Promise.all([
    keysetPage(spec, { cursor, limit }, (p) =>
      db
        .select({
          __key: keysOf(spec),
          id: solutions.id,
          slug: solutions.slug,
          name: solutions.name,
          summary: solutions.summary,
          icon: solutions.icon,
          iconUrl: solutions.iconUrl,
          color: solutions.color,
          status: solutions.status,
          groupId: solutions.groupId,
          groupPosition: solutions.groupPosition,
          groupLabel: solutionGroups.label,
          updatedAt: solutions.updatedAt,
          siteIds: mappedSiteIds('SOLUTION', solutions.id),
        })
        .from(solutions)
        .innerJoin(solutionGroups, eq(solutionGroups.id, solutions.groupId))
        .where(and(where, p.where))
        .orderBy(...p.orderBy)
        .limit(p.limit),
    ),
    db.select({ total: count() }).from(solutions).where(where),
  ]);
  return c.json({
    success: true,
    data: page.data,
    meta: { limit, total: totalRes[0]?.total ?? 0, ...page.cursors },
  });
});

r.get('/:id', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const [full, sites] = await Promise.all([
    loadSolution({ id }),
    db
      .select({ siteIds: mappedSiteIds('SOLUTION', solutions.id) })
      .from(solutions)
      .where(eq(solutions.id, id)),
  ]);
  if (!full) throw notFound('Solution');
  return c.json({ success: true, data: toEditor(full, sites[0]?.siteIds ?? []) });
});

// PREVIEW: the page as a website would get it (draft or not, every linked service and related page)
r.get('/:id/preview', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const full = await loadSolution({ id });
  if (!full) throw notFound('Solution');
  const data = buildSolutionPage(full, {
    index: await indexInGroup(id, full.groupId),
    featured: false,
  });
  return c.json({ success: true, data });
});

// CREATE: a draft at the end of its group, on no website yet, so nothing to revalidate
r.post('/', validate('json', createSolutionSchema), async (c) => {
  const body = c.req.valid('json');
  await assertGroup(body.groupId);
  const [row] = await uniqueOr409(SLUG_TAKEN, async () =>
    db
      .insert(solutions)
      .values({ ...body, groupPosition: await endOfGroup(body.groupId), status: 'draft' })
      .returning(),
  );
  return c.json({ success: true, data: row }, 201);
});

// UPDATE the main fields (Basic, Hero, Process switch, Results note, CTA, SEO).
// A new group: the page goes to the end of it.
r.patch('/:id', validate('param', idParam), validate('json', updateSolutionSchema), async (c) => {
  const { id } = c.req.valid('param');
  const body = c.req.valid('json');
  const now = await current(id);
  const moved = body.groupId !== undefined && body.groupId !== now.groupId;
  if (moved) await assertGroup(body.groupId!);

  const before = await Revalidation.collectSolution(id);
  const beforeGroup = moved ? await Revalidation.collectSolutionGroup(now.groupId) : undefined;
  const [row] = await uniqueOr409(SLUG_TAKEN, async () =>
    db
      .update(solutions)
      .set({ ...body, ...(moved ? { groupPosition: await endOfGroup(body.groupId!) } : {}) })
      .where(eq(solutions.id, id))
      .returning(),
  );
  if (!row) throw notFound('Solution');

  // a draft is not on any website: only a live page needs a refresh
  if (now.status === 'published' || row.status === 'published') {
    const after = await Revalidation.collectSolution(id);
    Revalidation.dispatch(
      Revalidation.merge(before, after, ...(beforeGroup ? [beforeGroup] : [])),
      'solution.update',
    );
  }
  return c.json({ success: true, data: row });
});

// DELETE: the page, every list and join (cascade, also in other pages' related) and its mappings
r.delete('/:id', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const target = await Revalidation.collectSolution(id);
  const deleted = await db.transaction(async (tx) => {
    await deleteMappings(tx, 'SOLUTION', [id]);
    const [row] = await tx.delete(solutions).where(eq(solutions.id, id)).returning({ id: solutions.id });
    return row;
  });
  if (!deleted) throw notFound('Solution');
  Revalidation.dispatch(target, 'solution.delete');
  return c.json({ success: true, data: { deleted: true } });
});

// ───────── Publish ─────────

r.post('/:id/publish', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const [s] = await db.select().from(solutions).where(eq(solutions.id, id));
  if (!s) throw notFound('Solution');
  const missing = missingForPublish(s);
  if (missing.length)
    throw new AppError(422, 'PAGE_INCOMPLETE', 'Fill the hero and the call to action before publishing', {
      missing,
    });
  const [row] = await db
    .update(solutions)
    .set({ status: 'published', publishedAt: sql`coalesce(${solutions.publishedAt}, now())` })
    .where(eq(solutions.id, id))
    .returning();
  Revalidation.dispatch(await Revalidation.collectSolution(id), 'solution.publish');
  return c.json({ success: true, data: row });
});

r.post('/:id/unpublish', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const row = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(solutions)
      .set({ status: 'draft' })
      .where(eq(solutions.id, id))
      .returning();
    // offline: it gives up its Featured and home page places on every website
    if (updated) await unfeature(tx, 'SOLUTION', id);
    return updated;
  });
  if (!row) throw notFound('Solution');
  Revalidation.dispatch(await Revalidation.collectSolution(id), 'solution.unpublish');
  return c.json({ success: true, data: row });
});

// ───────── Websites ─────────

// GET /admin/solutions/:id/sites — the sites it is on, and the sites its group is on
r.get('/:id/sites', validate('param', idParam), async (c) => {
  const [row] = await db
    .select({
      siteIds: mappedSiteIds('SOLUTION', solutions.id),
      groupSiteIds: mappedSiteIds('SOLUTION_GROUP', solutions.groupId),
    })
    .from(solutions)
    .where(eq(solutions.id, c.req.valid('param').id));
  if (!row) throw notFound('Solution');
  return c.json({ success: true, data: row });
});

// PUT /admin/solutions/:id/sites { siteIds } — the sites that show it. The old and new sites refresh.
r.put('/:id/sites', validate('param', idParam), validate('json', siteIdsSchema), async (c) => {
  const { id } = c.req.valid('param');
  await current(id);
  const beforeTarget = await Revalidation.collectSolution(id);
  const { after } = await setSites('SOLUTION', id, c.req.valid('json').siteIds);
  Revalidation.dispatch(
    Revalidation.merge(beforeTarget, await Revalidation.collectSolution(id)),
    'solution.sites',
  );
  return c.json({ success: true, data: { siteIds: after } });
});

// ───────── Tabs ─────────

// PUT /admin/solutions/:id/sections/:key — one section's on/off and heading (null = the website's default)
r.put(
  '/:id/sections/:key',
  validate('param', solutionSectionParam),
  validate('json', solutionSectionSchema),
  async (c) => {
    const { id, key } = c.req.valid('param');
    const b = c.req.valid('json');
    const values = {
      enabled: b.enabled,
      eyebrow: b.eyebrow ?? null,
      heading: b.heading ?? null,
      intro: b.intro ?? null,
    };
    await saveTab(id, `solution.section.${key}`, async (tx) => {
      await tx
        .insert(solutionSections)
        .values({ solutionId: id, sectionKey: key, ...values })
        .onConflictDoUpdate({
          target: [solutionSections.solutionId, solutionSections.sectionKey],
          set: { ...values, updatedAt: new Date() },
        });
    });
    return c.json({ success: true, data: { saved: true } });
  },
);

// The list tabs: the whole list each time. Old rows go, the new ones get position = their index.

r.put('/:id/stats/:block', validate('param', statParam), validate('json', statsSchema), async (c) => {
  const { id, block } = c.req.valid('param');
  const { items } = c.req.valid('json');
  if (items.length > STAT_LIMITS[block]) throw badRequest(`At most ${STAT_LIMITS[block]} figures here`);
  await saveTab(id, `solution.stats.${block}`, async (tx) => {
    await tx
      .delete(solutionStats)
      .where(and(eq(solutionStats.solutionId, id), eq(solutionStats.block, block)));
    if (items.length)
      await tx
        .insert(solutionStats)
        .values(items.map((s, position) => ({ solutionId: id, block, position, ...s })));
  });
  return c.json({ success: true, data: { saved: items.length } });
});

r.put('/:id/challenges', validate('param', idParam), validate('json', challengesSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { items } = c.req.valid('json');
  await saveTab(id, 'solution.challenges', async (tx) => {
    await tx.delete(solutionChallenges).where(eq(solutionChallenges.solutionId, id));
    if (items.length)
      await tx
        .insert(solutionChallenges)
        .values(items.map((x, position) => ({ solutionId: id, position, ...x })));
  });
  return c.json({ success: true, data: { saved: items.length } });
});

r.put('/:id/capabilities', validate('param', idParam), validate('json', capabilitiesSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { items } = c.req.valid('json');
  await saveTab(id, 'solution.capabilities', async (tx) => {
    await tx.delete(solutionCapabilities).where(eq(solutionCapabilities.solutionId, id));
    if (items.length)
      await tx.insert(solutionCapabilities).values(
        items.map((x, position) => ({
          solutionId: id,
          position,
          icon: x.icon ?? null,
          iconUrl: x.iconUrl ?? null,
          title: x.title,
          description: x.description,
        })),
      );
  });
  return c.json({ success: true, data: { saved: items.length } });
});

r.put('/:id/process-steps', validate('param', idParam), validate('json', solutionStepsSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { items } = c.req.valid('json');
  await saveTab(id, 'solution.process-steps', async (tx) => {
    await tx.delete(solutionProcessSteps).where(eq(solutionProcessSteps.solutionId, id));
    if (items.length)
      await tx.insert(solutionProcessSteps).values(
        items.map((x, position) => ({
          solutionId: id,
          position,
          title: x.title,
          description: x.description,
          duration: x.duration ?? null,
        })),
      );
  });
  return c.json({ success: true, data: { saved: items.length } });
});

r.put('/:id/faqs', validate('param', idParam), validate('json', solutionFaqsSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { items } = c.req.valid('json');
  await saveTab(id, 'solution.faqs', async (tx) => {
    await tx.delete(solutionFaqs).where(eq(solutionFaqs.solutionId, id));
    if (items.length)
      await tx.insert(solutionFaqs).values(items.map((x, position) => ({ solutionId: id, position, ...x })));
  });
  return c.json({ success: true, data: { saved: items.length } });
});

// PUT /admin/solutions/:id/services { serviceIds } — "Services involved", in this order
r.put('/:id/services', validate('param', idParam), validate('json', solutionServicesSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { serviceIds } = c.req.valid('json');
  if (serviceIds.length) {
    const found = await db.select({ id: services.id }).from(services).where(inArray(services.id, serviceIds));
    const have = new Set(found.map((s) => s.id));
    const missing = serviceIds.filter((sid) => !have.has(sid));
    if (missing.length) throw badRequest('Some services do not exist — nothing was saved', { missing });
  }
  await saveTab(id, 'solution.services', async (tx) => {
    await tx.delete(solutionServices).where(eq(solutionServices.solutionId, id));
    if (serviceIds.length)
      await tx
        .insert(solutionServices)
        .values(serviceIds.map((serviceId, position) => ({ solutionId: id, serviceId, position })));
  });
  return c.json({ success: true, data: { saved: serviceIds.length } });
});

// PUT /admin/solutions/:id/related { solutionIds } — at most 3 other solutions, in this order
r.put('/:id/related', validate('param', idParam), validate('json', relatedSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { solutionIds } = c.req.valid('json');
  if (solutionIds.includes(id)) throw badRequest('A solution cannot be related to itself');
  if (solutionIds.length) {
    const found = await db
      .select({ id: solutions.id })
      .from(solutions)
      .where(inArray(solutions.id, solutionIds));
    const have = new Set(found.map((s) => s.id));
    const missing = solutionIds.filter((sid) => !have.has(sid));
    if (missing.length) throw badRequest('Some solutions do not exist — nothing was saved', { missing });
  }
  await saveTab(id, 'solution.related', async (tx) => {
    await tx.delete(solutionRelated).where(eq(solutionRelated.solutionId, id));
    if (solutionIds.length)
      await tx
        .insert(solutionRelated)
        .values(solutionIds.map((relatedId, position) => ({ solutionId: id, relatedId, position })));
  });
  return c.json({ success: true, data: { saved: solutionIds.length } });
});

export default r;
