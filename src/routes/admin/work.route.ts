import { Hono } from 'hono';
import { z } from 'zod';
import { and, asc, count, eq, getTableColumns, ilike, inArray, ne, or } from 'drizzle-orm';
import { db } from '../../config/db';
import {
  caseStudies,
  faqIntroFor,
  stackIntroFor,
  workflowIntroFor,
  overviewTextFor,
  WORK_WORKFLOW_STEPS,
  workWorkflowSteps,
  workCategories,
  workFaqs,
  workGalleryItems,
  workIntegrations,
  workItemCategories,
  workProjectFeatures,
  workItemIntegrationGroups,
  workItemIntegrations,
  workItems,
  workSizes,
  workItemTechnologies,
  workItemTechnologyAlternatives,
  workRelated,
  workTechnologies,
  workTechnologyAlternatives,
} from '../../db/schema';
import { badRequest, notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { likePattern } from '../../lib/pagination';
import { keyOf, keysetPage, keysOf } from '../../lib/keyset';
import { requireRole } from '../../middlewares/rbac';
import { idParam } from '../../validators/common.validator';
import { createWorkSchema, updateWorkSchema, workListQuery } from '../../validators/work.validator';
import type { PluginCard, StackEntry, workInputSchema } from '../../validators/work.validator';
import { deleteMappings, unfeature } from '../../services/entity.service';
import { mappedSiteIds, setSites } from '../../services/siteAccess.service';
import { Revalidation } from '../../services/revalidation.service';
import type { AppEnv } from '../../types';

const r = new Hono<AppEnv>();
r.use('*', requireRole('CONTENT_WRITER'));

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type WorkContent = typeof workInputSchema._output;
const LIST_KEYS = [
  'categoryIds',
  'features',
  'platformIds',
  'builtWithIds',
  'platforms',
  'builtWith',
  'integrationGroups',
  'gallery',
  'faqs',
  'workflowSteps',
  'relatedIds',
] as const;
type WorkLists = Partial<Pick<WorkContent, (typeof LIST_KEYS)[number]>>;

/** 400 on the field when a picked id is not in its table */
async function assertIds(
  path: string,
  list: string[] | undefined,
  table: typeof workCategories | typeof workTechnologies | typeof workIntegrations,
  what: string,
) {
  if (!list?.length) return;
  const rows = await db.select({ id: table.id }).from(table).where(inArray(table.id, list));
  if (rows.length !== list.length)
    throw badRequest(`One or more ${what} do not exist`, [{ path, message: `Pick ${what} from the list` }]);
}

async function assertReferences(b: WorkLists, workId: string) {
  await Promise.all([
    assertIds('categoryIds', b.categoryIds, workCategories, 'industries'),
    assertIds('platformIds', b.platformIds, workTechnologies, 'platforms'),
    assertIds('builtWithIds', b.builtWithIds, workTechnologies, 'technologies'),
    assertIds(
      'platforms',
      b.platforms?.map((x) => x.technologyId),
      workTechnologies,
      'platforms',
    ),
    assertIds(
      'builtWith',
      b.builtWith?.map((x) => x.technologyId),
      workTechnologies,
      'technologies',
    ),
    assertIds(
      'integrationGroups',
      b.integrationGroups?.flatMap((card) => card.items.map((x) => x.integrationId)),
      workIntegrations,
      'plugins',
    ),
  ]);
  if (b.relatedIds?.length) {
    if (b.relatedIds.includes(workId))
      throw badRequest('A project cannot be related to itself', [
        { path: 'relatedIds', message: 'Pick other projects' },
      ]);
    const rows = await db
      .select({ id: workItems.id })
      .from(workItems)
      .where(inArray(workItems.id, b.relatedIds));
    if (rows.length !== b.relatedIds.length)
      throw badRequest('One or more related projects do not exist', [
        { path: 'relatedIds', message: 'Pick projects from the list' },
      ]);
  }
}

/** A technology has one role per project: sending only one list must not clash with the other one */
async function assertTechRoles(id: string, b: WorkLists) {
  const sentPlatforms = b.platforms?.map((x) => x.technologyId) ?? b.platformIds;
  const sentBuiltWith = b.builtWith?.map((x) => x.technologyId) ?? b.builtWithIds;
  if (!sentPlatforms && !sentBuiltWith) return;
  const stored = await db
    .select({ technologyId: workItemTechnologies.technologyId, role: workItemTechnologies.role })
    .from(workItemTechnologies)
    .where(eq(workItemTechnologies.workId, id));
  const platforms = sentPlatforms ?? stored.filter((x) => x.role === 'platform').map((x) => x.technologyId);
  const builtWith = sentBuiltWith ?? stored.filter((x) => x.role === 'built_with').map((x) => x.technologyId);
  if (platforms.some((t) => builtWith.includes(t)))
    throw badRequest('A technology is either a platform or "built with", not both', [
      {
        path: sentBuiltWith
          ? b.builtWith
            ? 'builtWith'
            : 'builtWithIds'
          : b.platforms
            ? 'platforms'
            : 'platformIds',
        message: 'Already picked in the other list',
      },
    ]);
}

/** From must not be bigger than To, also when a save sends only one of them */
async function assertSize(id: string, b: Partial<WorkContent>) {
  if (b.sizeFromId === undefined && b.sizeToId === undefined) return;
  const [cur] = await db
    .select({ sizeFromId: workItems.sizeFromId, sizeToId: workItems.sizeToId })
    .from(workItems)
    .where(eq(workItems.id, id));
  const from = b.sizeFromId === undefined ? cur?.sizeFromId : b.sizeFromId;
  const to = b.sizeToId === undefined ? cur?.sizeToId : b.sizeToId;
  const picked = [from, to].filter((x): x is string => !!x);
  if (!picked.length) return;
  const rows = await db
    .select({ id: workSizes.id, position: workSizes.position })
    .from(workSizes)
    .where(inArray(workSizes.id, picked));
  const at = (x: string | null | undefined) => rows.find((r) => r.id === x);
  for (const [key, value] of [
    ['sizeFromId', b.sizeFromId],
    ['sizeToId', b.sizeToId],
  ] as const)
    if (value && !at(value))
      throw badRequest('The size does not exist', [{ path: key, message: 'Pick a size from the list' }]);
  if (from && to && at(from) && at(to) && at(from)!.position > at(to)!.position)
    throw badRequest('The size "Up to" is smaller than the size', [
      { path: 'sizeToId', message: 'Pick a size the same as or bigger than the first one' },
    ]);
}

type StackText = Omit<StackEntry, 'technologyId'>;

/**
 * The platforms and "built with" lists, with what the stack section says about each one here.
 * Sent with its text, a technology gets that text. Sent as an id only, it keeps the text it has on
 * this project, or starts with the catalog's when it is new here.
 */
async function writeStack(tx: Tx, id: string, b: WorkLists) {
  const sent = (
    [
      ['platform', b.platforms ?? b.platformIds?.map((technologyId) => ({ technologyId }))],
      ['built_with', b.builtWith ?? b.builtWithIds?.map((technologyId) => ({ technologyId }))],
    ] as const
  ).filter((x): x is [(typeof x)[0], NonNullable<(typeof x)[1]>] => !!x[1]);
  if (!sent.length) return;
  const roles = sent.map(([role]) => role);

  const [stored, storedAlts] = await Promise.all([
    tx.select().from(workItemTechnologies).where(eq(workItemTechnologies.workId, id)),
    tx
      .select()
      .from(workItemTechnologyAlternatives)
      .where(eq(workItemTechnologyAlternatives.workId, id))
      .orderBy(asc(workItemTechnologyAlternatives.position)),
  ]);
  const isNew = (techId: string) => !stored.some((s) => s.technologyId === techId);
  const fromCatalog = sent.flatMap(([, list]) =>
    list.filter((x) => !('alternatives' in x) && isNew(x.technologyId)).map((x) => x.technologyId),
  );
  const [catalog, catalogAlts] = fromCatalog.length
    ? await Promise.all([
        tx.select().from(workTechnologies).where(inArray(workTechnologies.id, fromCatalog)),
        tx
          .select()
          .from(workTechnologyAlternatives)
          .where(inArray(workTechnologyAlternatives.technologyId, fromCatalog))
          .orderBy(asc(workTechnologyAlternatives.position)),
      ])
    : [[], []];

  const textOf = (x: { technologyId: string } | StackEntry): StackText => {
    if ('alternatives' in x) return x;
    const own = stored.find((s) => s.technologyId === x.technologyId);
    const from = own ?? catalog.find((c) => c.id === x.technologyId);
    const alts = own
      ? storedAlts.filter((a) => a.technologyId === x.technologyId)
      : catalogAlts.filter((a) => a.technologyId === x.technologyId);
    return {
      layer: from?.layer ?? null,
      summary: from?.summary ?? null,
      whyUsed: from?.whyUsed ?? null,
      compareNote: from?.compareNote ?? null,
      alternatives: alts.map((a) => a.name),
    };
  };
  const rows = sent.flatMap(([role, list]) =>
    list.map((x, position) => ({ technologyId: x.technologyId, role, position, ...textOf(x) })),
  );

  // the technologies of the lists sent, before and after, lose their old text first
  const touched = [
    ...new Set([
      ...stored.filter((s) => roles.includes(s.role)).map((s) => s.technologyId),
      ...rows.map((x) => x.technologyId),
    ]),
  ];
  if (touched.length)
    await tx
      .delete(workItemTechnologyAlternatives)
      .where(
        and(
          eq(workItemTechnologyAlternatives.workId, id),
          inArray(workItemTechnologyAlternatives.technologyId, touched),
        ),
      );
  await tx
    .delete(workItemTechnologies)
    .where(and(eq(workItemTechnologies.workId, id), inArray(workItemTechnologies.role, roles)));
  if (!rows.length) return;
  await tx.insert(workItemTechnologies).values(
    rows.map(({ alternatives: _alternatives, ...x }) => ({
      workId: id,
      ...x,
      layer: x.layer ?? null,
      summary: x.summary ?? null,
      whyUsed: x.whyUsed ?? null,
      compareNote: x.compareNote ?? null,
    })),
  );
  const alts = rows.flatMap((x) =>
    x.alternatives.map((name, position) => ({ workId: id, technologyId: x.technologyId, name, position })),
  );
  if (alts.length) await tx.insert(workItemTechnologyAlternatives).values(alts);
}

/** The plugins section's cards, each with its plugins; a plugin's position runs across the cards */
async function writePluginCards(tx: Tx, id: string, cards: PluginCard[]) {
  await tx.delete(workItemIntegrations).where(eq(workItemIntegrations.workId, id));
  await tx.delete(workItemIntegrationGroups).where(eq(workItemIntegrationGroups.workId, id));
  if (!cards.length) return;
  const made = await tx
    .insert(workItemIntegrationGroups)
    .values(
      cards.map(({ items: _items, ...card }, position) => ({
        workId: id,
        icon: card.icon ?? null,
        stage: card.stage ?? null,
        name: card.name,
        description: card.description ?? null,
        position,
      })),
    )
    .returning({ id: workItemIntegrationGroups.id, position: workItemIntegrationGroups.position });
  const items = cards.flatMap((card, c) =>
    card.items.map((x) => ({
      workId: id,
      integrationId: x.integrationId,
      groupId: made.find((m) => m.position === c)!.id,
      title: x.title,
      note: x.note ?? null,
    })),
  );
  if (items.length)
    await tx.insert(workItemIntegrations).values(items.map((x, position) => ({ ...x, position })));
}

async function writeLists(tx: Tx, id: string, b: WorkLists) {
  if (b.categoryIds) {
    await tx.delete(workItemCategories).where(eq(workItemCategories.workId, id));
    if (b.categoryIds.length)
      await tx
        .insert(workItemCategories)
        .values(b.categoryIds.map((categoryId, position) => ({ workId: id, categoryId, position })));
  }
  if (b.features) {
    await tx.delete(workProjectFeatures).where(eq(workProjectFeatures.workId, id));
    if (b.features.length)
      await tx
        .insert(workProjectFeatures)
        .values(
          b.features.map((f, position) => ({ workId: id, icon: f.icon ?? null, name: f.name, position })),
        );
  }
  await writeStack(tx, id, b);
  if (b.integrationGroups) await writePluginCards(tx, id, b.integrationGroups);
  if (b.gallery) {
    await tx.delete(workGalleryItems).where(eq(workGalleryItems.workId, id));
    if (b.gallery.length)
      await tx
        .insert(workGalleryItems)
        .values(b.gallery.map((x, position) => ({ ...x, workId: id, position })));
  }
  if (b.workflowSteps) {
    await tx.delete(workWorkflowSteps).where(eq(workWorkflowSteps.workId, id));
    if (b.workflowSteps.length)
      await tx.insert(workWorkflowSteps).values(
        b.workflowSteps.map((x, position) => ({
          workId: id,
          icon: x.icon ?? null,
          title: x.title,
          description: x.description ?? null,
          position,
        })),
      );
  }
  if (b.faqs) {
    await tx.delete(workFaqs).where(eq(workFaqs.workId, id));
    if (b.faqs.length)
      await tx.insert(workFaqs).values(b.faqs.map((x, position) => ({ ...x, workId: id, position })));
  }
  if (b.relatedIds) {
    await tx.delete(workRelated).where(eq(workRelated.workId, id));
    if (b.relatedIds.length)
      await tx
        .insert(workRelated)
        .values(b.relatedIds.map((relatedWorkId, position) => ({ workId: id, relatedWorkId, position })));
  }
}

/** The PATCH body split into work_items columns and child lists */
function split(body: Partial<WorkContent>) {
  const main: Record<string, unknown> = {};
  const lists: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body))
    ((LIST_KEYS as readonly string[]).includes(k) ? lists : main)[k] = v;
  return { main: main as Partial<typeof workItems.$inferInsert>, lists: lists as WorkLists };
}

/** Everything the editor shows for one project */
async function workDetail(id: string) {
  const [item] = await db.select().from(workItems).where(eq(workItems.id, id));
  if (!item) return null;
  const [
    categories,
    features,
    technologies,
    integrations,
    gallery,
    faqs,
    workflowSteps,
    related,
    sites,
    workCaseStudies,
    alternatives,
    pluginCardRows,
  ] = await Promise.all([
    db
      .select({ id: workCategories.id, slug: workCategories.slug, name: workCategories.name })
      .from(workItemCategories)
      .innerJoin(workCategories, eq(workCategories.id, workItemCategories.categoryId))
      .where(eq(workItemCategories.workId, id))
      .orderBy(asc(workItemCategories.position)),
    db
      .select({ icon: workProjectFeatures.icon, name: workProjectFeatures.name })
      .from(workProjectFeatures)
      .where(eq(workProjectFeatures.workId, id))
      .orderBy(asc(workProjectFeatures.position)),
    db
      .select({
        id: workTechnologies.id,
        slug: workTechnologies.slug,
        name: workTechnologies.name,
        logoSrc: workTechnologies.logoSrc,
        role: workItemTechnologies.role,
        layer: workItemTechnologies.layer,
        summary: workItemTechnologies.summary,
        whyUsed: workItemTechnologies.whyUsed,
        compareNote: workItemTechnologies.compareNote,
      })
      .from(workItemTechnologies)
      .innerJoin(workTechnologies, eq(workTechnologies.id, workItemTechnologies.technologyId))
      .where(eq(workItemTechnologies.workId, id))
      .orderBy(asc(workItemTechnologies.position)),
    db
      .select({
        id: workIntegrations.id,
        slug: workIntegrations.slug,
        name: workIntegrations.name,
        logoSrc: workIntegrations.logoSrc,
        groupId: workItemIntegrations.groupId,
        title: workItemIntegrations.title,
        note: workItemIntegrations.note,
      })
      .from(workItemIntegrations)
      .innerJoin(workIntegrations, eq(workIntegrations.id, workItemIntegrations.integrationId))
      .where(eq(workItemIntegrations.workId, id))
      .orderBy(asc(workItemIntegrations.position)),
    db
      .select({ src: workGalleryItems.src, alt: workGalleryItems.alt, caption: workGalleryItems.caption })
      .from(workGalleryItems)
      .where(eq(workGalleryItems.workId, id))
      .orderBy(asc(workGalleryItems.position)),
    db
      .select({ question: workFaqs.question, answer: workFaqs.answer })
      .from(workFaqs)
      .where(eq(workFaqs.workId, id))
      .orderBy(asc(workFaqs.position)),
    db
      .select({
        icon: workWorkflowSteps.icon,
        title: workWorkflowSteps.title,
        description: workWorkflowSteps.description,
      })
      .from(workWorkflowSteps)
      .where(eq(workWorkflowSteps.workId, id))
      .orderBy(asc(workWorkflowSteps.position)),
    db
      .select({ id: workItems.id, slug: workItems.slug, title: workItems.title })
      .from(workRelated)
      .innerJoin(workItems, eq(workItems.id, workRelated.relatedWorkId))
      .where(eq(workRelated.workId, id))
      .orderBy(asc(workRelated.position)),
    db
      .select({ siteIds: mappedSiteIds('WORK', workItems.id) })
      .from(workItems)
      .where(eq(workItems.id, id)),
    // the case studies about this project (set in the case study editor)
    db
      .select({
        id: caseStudies.id,
        slug: caseStudies.slug,
        client: caseStudies.client,
        headline: caseStudies.headline,
        status: caseStudies.status,
      })
      .from(caseStudies)
      .where(eq(caseStudies.workId, id))
      .orderBy(asc(caseStudies.client)),
    db
      .select({
        technologyId: workItemTechnologyAlternatives.technologyId,
        name: workItemTechnologyAlternatives.name,
      })
      .from(workItemTechnologyAlternatives)
      .where(eq(workItemTechnologyAlternatives.workId, id))
      .orderBy(asc(workItemTechnologyAlternatives.position)),
    db
      .select()
      .from(workItemIntegrationGroups)
      .where(eq(workItemIntegrationGroups.workId, id))
      .orderBy(asc(workItemIntegrationGroups.position)),
  ]);
  const tech = (role: 'platform' | 'built_with') =>
    technologies
      .filter((t) => t.role === role)
      .map(({ role: _role, ...t }) => ({
        ...t,
        alternatives: alternatives.filter((a) => a.technologyId === t.id).map((a) => a.name),
      }));
  return {
    ...item,
    categories,
    features,
    platforms: tech('platform'),
    builtWith: tech('built_with'),
    // the plugins section: its cards, each with its plugins and what they did here
    integrationGroups: pluginCardRows.map(({ id: cardId, workId: _w, position: _p, ...card }) => ({
      ...card,
      items: integrations
        .filter((x) => x.groupId === cardId)
        .map(({ groupId: _g, ...x }) => ({ ...x, title: x.title ?? x.name })),
    })),
    gallery,
    workflowSteps,
    faqs,
    related,
    siteIds: sites[0]?.siteIds ?? [],
    caseStudies: workCaseStudies,
  };
}

r.get('/', validate('query', workListQuery), async (c) => {
  const { cursor, limit, q, status, categoryId } = c.req.valid('query');
  const conds = [];
  if (status) conds.push(eq(workItems.status, status));
  if (categoryId)
    conds.push(
      inArray(
        workItems.id,
        db
          .select({ workId: workItemCategories.workId })
          .from(workItemCategories)
          .where(eq(workItemCategories.categoryId, categoryId)),
      ),
    );
  if (q)
    conds.push(
      or(
        ilike(workItems.slug, likePattern(q)),
        ilike(workItems.title, likePattern(q)),
        ilike(workItems.tagline, likePattern(q)),
      )!,
    );
  const where = conds.length ? and(...conds) : undefined;
  const spec = { sig: 'work', keys: [keyOf(workItems.updatedAt, 'desc'), keyOf(workItems.id, 'desc')] };
  const [page, [total]] = await Promise.all([
    keysetPage(spec, { cursor, limit }, (p) =>
      db
        .select({ ...getTableColumns(workItems), __key: keysOf(spec) })
        .from(workItems)
        .where(and(where, p.where))
        .orderBy(...p.orderBy)
        .limit(p.limit),
    ),
    db.select({ total: count() }).from(workItems).where(where),
  ]);
  return c.json({
    success: true,
    data: page.data,
    meta: { limit, total: Number(total?.total ?? 0), ...page.cursors },
  });
});

/** Every project that is not archived: id, slug, title and status, for the "Similar projects" picker */
r.get('/options', async (c) => {
  const data = await db
    .select({ id: workItems.id, slug: workItems.slug, title: workItems.title, status: workItems.status })
    .from(workItems)
    .where(ne(workItems.status, 'archived'))
    .orderBy(asc(workItems.title));
  return c.json({ success: true, data });
});

r.post('/', validate('json', createWorkSchema), async (c) => {
  const body = c.req.valid('json');
  const row = await db.transaction(async (tx) => {
    const [made] = await tx
      .insert(workItems)
      .values({
        slug: body.slug,
        title: body.title,
        tagline: body.tagline ?? null,
        status: 'draft',
        // the rest of both sections comes from the column defaults
        faqIntro: faqIntroFor(body.title),
        stackIntro: stackIntroFor(body.title),
        workflowIntro: workflowIntroFor(body.title),
        overviewText: overviewTextFor(body.title),
        pluginsTitleAccent: body.title,
      })
      .returning();
    if (!made) throw new Error('Work insert did not return a row');
    // the usual steps, written out: the admin changes them
    await tx
      .insert(workWorkflowSteps)
      .values(WORK_WORKFLOW_STEPS.map((s, position) => ({ ...s, workId: made.id, position })));
    return made;
  });
  return c.json({ success: true, data: row }, 201);
});

r.get('/:id', validate('param', idParam), async (c) => {
  const data = await workDetail(c.req.valid('param').id);
  if (!data) throw notFound('Work item');
  return c.json({ success: true, data });
});

r.patch('/:id', validate('param', idParam), validate('json', updateWorkSchema), async (c) => {
  const { id } = c.req.valid('param');
  const body = c.req.valid('json');
  const [current] = await db.select({ status: workItems.status }).from(workItems).where(eq(workItems.id, id));
  if (!current) throw notFound('Work item');
  const { main, lists } = split(body);
  await assertReferences(lists, id);
  if (main.overviewCaseStudyId) {
    const [cs] = await db
      .select({ id: caseStudies.id })
      .from(caseStudies)
      .where(eq(caseStudies.id, main.overviewCaseStudyId));
    if (!cs)
      throw badRequest('The case study does not exist', [
        { path: 'overviewCaseStudyId', message: 'Pick a case study from the list' },
      ]);
  }
  await assertTechRoles(id, lists);
  await assertSize(id, body);
  const before = await Revalidation.collect('WORK', id);
  const [row] = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(workItems)
      .set({ ...main, updatedAt: new Date() })
      .where(eq(workItems.id, id))
      .returning();
    if (!updated) throw notFound('Work item');
    await writeLists(tx, id, lists);
    return [updated];
  });
  if (current.status === 'published' || row.status === 'published')
    Revalidation.dispatch(Revalidation.merge(before, await Revalidation.collect('WORK', id)), 'work.update');
  return c.json({ success: true, data: row });
});

// Same mapping controls as Services: [] means this Work item is not shown on any website.
r.get('/:id/sites', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const [row] = await db
    .select({ siteIds: mappedSiteIds('WORK', workItems.id) })
    .from(workItems)
    .where(eq(workItems.id, id));
  if (!row) throw notFound('Work item');
  return c.json({ success: true, data: row });
});

r.put(
  '/:id/sites',
  validate('param', idParam),
  validate('json', z.object({ siteIds: z.array(z.string().uuid()) })),
  async (c) => {
    const { id } = c.req.valid('param');
    const [exists] = await db
      .select({ id: workItems.id, status: workItems.status })
      .from(workItems)
      .where(eq(workItems.id, id));
    if (!exists) throw notFound('Work item');
    const before = await Revalidation.collect('WORK', id);
    const { after } = await setSites('WORK', id, c.req.valid('json').siteIds);
    if (exists.status === 'published')
      Revalidation.dispatch(Revalidation.merge(before, await Revalidation.collect('WORK', id)), 'work.sites');
    return c.json({ success: true, data: { siteIds: after } });
  },
);

// ───────── Publish ─────────
// Like a service: status = published puts the card live on /work; pagePublished opens /work/<slug> too.
// The website shows the page only when both are on.

/** The card and the page both need the featured image and an industry */
async function assertReady(id: string) {
  const [current] = await db.select().from(workItems).where(eq(workItems.id, id));
  if (!current) throw notFound('Work item');
  if (!current.screenshotSrc || !current.screenshotAlt)
    throw badRequest('Add the featured image and its alt text (Listing card tab) before publishing', [
      { path: current.screenshotSrc ? 'screenshotAlt' : 'screenshotSrc', message: 'Needed to publish' },
    ]);
  const [industries] = await db
    .select({ total: count() })
    .from(workItemCategories)
    .where(eq(workItemCategories.workId, id));
  if (!industries?.total)
    throw badRequest('Choose at least one industry (Hero tab) before publishing', [
      { path: 'categoryIds', message: 'Needed to publish' },
    ]);
}

r.post('/:id/publish', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  await assertReady(id);
  const [row] = await db
    .update(workItems)
    .set({ status: 'published', updatedAt: new Date() })
    .where(eq(workItems.id, id))
    .returning();
  if (!row) throw notFound('Work item');
  Revalidation.dispatch(await Revalidation.collect('WORK', id), 'work.publish');
  return c.json({ success: true, data: row });
});

/** The card goes offline (draft): it gives up its Featured places on every website; the page goes with it */
r.post('/:id/unpublish', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const before = await Revalidation.collect('WORK', id);
  const row = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(workItems)
      .set({ status: 'draft', updatedAt: new Date() })
      .where(eq(workItems.id, id))
      .returning();
    if (updated) await unfeature(tx, 'WORK', id);
    return updated;
  });
  if (!row) throw notFound('Work item');
  Revalidation.dispatch(before, 'work.unpublish');
  return c.json({ success: true, data: row });
});

/** The page /work/<slug>: open it (it shows once the card is live too) or hide it (the card stays) */
for (const [path, pagePublished] of [
  ['publish', true],
  ['unpublish', false],
] as const) {
  r.post(`/:id/page/${path}`, validate('param', idParam), async (c) => {
    const { id } = c.req.valid('param');
    if (pagePublished) await assertReady(id);
    const before = await Revalidation.collect('WORK', id);
    const [row] = await db
      .update(workItems)
      .set({ pagePublished, updatedAt: new Date() })
      .where(eq(workItems.id, id))
      .returning();
    if (!row) throw notFound('Work item');
    if (row.status === 'published')
      Revalidation.dispatch(
        Revalidation.merge(before, await Revalidation.collect('WORK', id)),
        `work.page-${path}`,
      );
    return c.json({ success: true, data: row });
  });
}

r.delete('/:id', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const target = await Revalidation.collect('WORK', id);
  await db.transaction(async (tx) => {
    await deleteMappings(tx, 'WORK', [id]);
    await tx.delete(workItems).where(eq(workItems.id, id));
  });
  Revalidation.dispatch(target, 'work.delete');
  return c.json({ success: true, data: { deleted: true } });
});

export default r;
