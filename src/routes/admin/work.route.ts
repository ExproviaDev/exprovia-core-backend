import { Hono } from 'hono';
import { z } from 'zod';
import { and, asc, count, eq, getTableColumns, ilike, inArray, or } from 'drizzle-orm';
import { db } from '../../config/db';
import {
  workCategories,
  caseStudies,
  workFacts,
  workGalleryItems,
  workHighlights,
  workItemCategories,
  workItems,
  workProcessSteps,
  workRelated,
  workResults,
  workSections,
  workServices,
  workStackItems,
  workTags,
  workTechGroups,
  workTechItems,
} from '../../db/schema';
import { badRequest, notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { likePattern } from '../../lib/pagination';
import { keyOf, keysetPage, keysOf } from '../../lib/keyset';
import { requireRole } from '../../middlewares/rbac';
import { idParam } from '../../validators/common.validator';
import { createWorkSchema, updateWorkSchema, workListQuery } from '../../validators/work.validator';
import type { workInputSchema } from '../../validators/work.validator';
import { deleteMappings, unfeature } from '../../services/entity.service';
import { mappedSiteIds, setSites } from '../../services/siteAccess.service';
import { Revalidation } from '../../services/revalidation.service';
import type { AppEnv } from '../../types';

const r = new Hono<AppEnv>();
r.use('*', requireRole('CONTENT_WRITER'));

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type WorkContent = typeof workInputSchema._output;
type WorkLists = Partial<
  Pick<
    WorkContent,
    | 'categoryIds'
    | 'tags'
    | 'results'
    | 'stack'
    | 'facts'
    | 'services'
    | 'highlights'
    | 'gallery'
    | 'process'
    | 'techStack'
    | 'relatedIds'
    | 'sectionHeadings'
  >
>;

async function assertReferences(categoryIds?: string[], relatedIds?: string[], workId?: string) {
  if (categoryIds?.length) {
    const rows = await db
      .select({ id: workCategories.id })
      .from(workCategories)
      .where(inArray(workCategories.id, categoryIds));
    if (rows.length !== new Set(categoryIds).size)
      throw badRequest('One or more Work categories do not exist');
  }
  if (relatedIds?.length) {
    if (workId && relatedIds.includes(workId)) throw badRequest('A Work item cannot be related to itself');
    const rows = await db
      .select({ id: workItems.id })
      .from(workItems)
      .where(inArray(workItems.id, relatedIds));
    if (rows.length !== new Set(relatedIds).size)
      throw badRequest('One or more related Work items do not exist');
  }
}

async function writeLists(tx: Tx, id: string, b: WorkLists) {
  if (b.categoryIds) {
    await tx.delete(workItemCategories).where(eq(workItemCategories.workId, id));
    if (b.categoryIds.length)
      await tx
        .insert(workItemCategories)
        .values(
          b.categoryIds.map((categoryId: string, position: number) => ({ workId: id, categoryId, position })),
        );
  }
  if (b.tags) {
    await tx.delete(workTags).where(eq(workTags.workId, id));
    if (b.tags.length)
      await tx.insert(workTags).values(b.tags.map((value, position) => ({ workId: id, value, position })));
  }
  if (b.results) {
    await tx.delete(workResults).where(eq(workResults.workId, id));
    if (b.results.length)
      await tx.insert(workResults).values(b.results.map((x, position) => ({ ...x, workId: id, position })));
  }
  if (b.stack) {
    await tx.delete(workStackItems).where(eq(workStackItems.workId, id));
    if (b.stack.length)
      await tx
        .insert(workStackItems)
        .values(b.stack.map((value, position) => ({ workId: id, value, position })));
  }
  if (b.facts) {
    await tx.delete(workFacts).where(eq(workFacts.workId, id));
    if (b.facts.length)
      await tx.insert(workFacts).values(b.facts.map((x, position) => ({ ...x, workId: id, position })));
  }
  if (b.services) {
    await tx.delete(workServices).where(eq(workServices.workId, id));
    if (b.services.length)
      await tx
        .insert(workServices)
        .values(b.services.map((value, position) => ({ workId: id, value, position })));
  }
  if (b.highlights) {
    await tx.delete(workHighlights).where(eq(workHighlights.workId, id));
    if (b.highlights.length)
      await tx
        .insert(workHighlights)
        .values(b.highlights.map((x, position) => ({ ...x, workId: id, position })));
  }
  if (b.gallery) {
    await tx.delete(workGalleryItems).where(eq(workGalleryItems.workId, id));
    if (b.gallery.length)
      await tx
        .insert(workGalleryItems)
        .values(b.gallery.map((x, position) => ({ ...x, workId: id, position })));
  }
  if (b.process) {
    await tx.delete(workProcessSteps).where(eq(workProcessSteps.workId, id));
    if (b.process.length)
      await tx
        .insert(workProcessSteps)
        .values(b.process.map((x, position) => ({ ...x, workId: id, position })));
  }
  if (b.techStack) {
    await tx.delete(workTechGroups).where(eq(workTechGroups.workId, id));
    for (const [position, group] of b.techStack.entries()) {
      const [g] = await tx
        .insert(workTechGroups)
        .values({ workId: id, name: group.group, position })
        .returning();
      if (g && group.items.length)
        await tx
          .insert(workTechItems)
          .values(group.items.map((value, i) => ({ groupId: g.id, value, position: i })));
    }
  }
  if (b.relatedIds) {
    await tx.delete(workRelated).where(eq(workRelated.workId, id));
    if (b.relatedIds.length)
      await tx.insert(workRelated).values(
        b.relatedIds.map((relatedWorkId: string, position: number) => ({
          workId: id,
          relatedWorkId,
          position,
        })),
      );
  }
  if (b.sectionHeadings) {
    await tx.delete(workSections).where(eq(workSections.workId, id));
    if (b.sectionHeadings.length)
      await tx.insert(workSections).values(
        b.sectionHeadings.map((s) => ({
          workId: id,
          sectionKey: s.key,
          eyebrow: s.eyebrow,
          heading: s.heading,
          intro: s.intro,
        })),
      );
  }
}

function columns(
  body: Partial<WorkContent> & {
    id?: string;
    createdAt?: Date;
    updatedAt?: Date;
    siteIds?: string[];
    categories?: unknown;
  },
) {
  const {
    id: _id,
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    siteIds: _siteIds,
    categories: _categories,
    categoryIds,
    tags,
    results,
    stack,
    facts,
    services,
    highlights,
    gallery,
    process,
    techStack,
    relatedIds,
    sectionHeadings,
    ...main
  } = body;
  return {
    main: main as Partial<typeof workItems.$inferInsert>,
    lists: {
      categoryIds,
      tags,
      results,
      stack,
      facts,
      services,
      highlights,
      gallery,
      process,
      techStack,
      relatedIds,
      sectionHeadings,
    },
  };
}

r.get('/', validate('query', workListQuery), async (c) => {
  const { cursor, limit, q, status, categoryId, featured } = c.req.valid('query');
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
  if (featured) conds.push(eq(workItems.featured, featured === 'true'));
  if (q)
    conds.push(
      or(
        ilike(workItems.slug, likePattern(q)),
        ilike(workItems.headline, likePattern(q)),
        ilike(workItems.client, likePattern(q)),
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

r.post('/', validate('json', createWorkSchema), async (c) => {
  const body = c.req.valid('json');
  await assertReferences([body.categoryId]);
  const [row] = await db.transaction(async (tx) => {
    const [item] = await tx
      .insert(workItems)
      .values({
        slug: body.slug,
        client: body.name,
        sector: '',
        tone: 'p',
        headline: body.name,
        summary: body.summary,
        visualKind: 'image',
        overlayTitle: body.name,
        overlayText: body.summary,
        status: 'draft',
      })
      .returning();
    if (!item) throw new Error('Work item insert did not return a row');
    await writeLists(tx, item.id, { categoryIds: [body.categoryId] });
    return [item];
  });
  return c.json({ success: true, data: row }, 201);
});

r.get('/:id', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const [item] = await db.select().from(workItems).where(eq(workItems.id, id));
  if (!item) throw notFound('Work item');
  const [
    categories,
    tags,
    results,
    stack,
    facts,
    services,
    highlights,
    gallery,
    process,
    groups,
    sections,
    related,
    sites,
    workCaseStudies,
  ] = await Promise.all([
    db
      .select({ id: workCategories.id, slug: workCategories.slug, name: workCategories.name })
      .from(workItemCategories)
      .innerJoin(workCategories, eq(workCategories.id, workItemCategories.categoryId))
      .where(eq(workItemCategories.workId, id))
      .orderBy(asc(workItemCategories.position)),
    db
      .select({ value: workTags.value })
      .from(workTags)
      .where(eq(workTags.workId, id))
      .orderBy(asc(workTags.position)),
    db
      .select({ value: workResults.value, label: workResults.label, detail: workResults.detail })
      .from(workResults)
      .where(eq(workResults.workId, id))
      .orderBy(asc(workResults.position)),
    db
      .select({ value: workStackItems.value })
      .from(workStackItems)
      .where(eq(workStackItems.workId, id))
      .orderBy(asc(workStackItems.position)),
    db
      .select({ label: workFacts.label, value: workFacts.value })
      .from(workFacts)
      .where(eq(workFacts.workId, id))
      .orderBy(asc(workFacts.position)),
    db
      .select({ value: workServices.value })
      .from(workServices)
      .where(eq(workServices.workId, id))
      .orderBy(asc(workServices.position)),
    db
      .select({
        icon: workHighlights.icon,
        title: workHighlights.title,
        description: workHighlights.description,
      })
      .from(workHighlights)
      .where(eq(workHighlights.workId, id))
      .orderBy(asc(workHighlights.position)),
    db
      .select({ src: workGalleryItems.src, alt: workGalleryItems.alt, caption: workGalleryItems.caption })
      .from(workGalleryItems)
      .where(eq(workGalleryItems.workId, id))
      .orderBy(asc(workGalleryItems.position)),
    db
      .select({
        title: workProcessSteps.title,
        description: workProcessSteps.description,
        duration: workProcessSteps.duration,
      })
      .from(workProcessSteps)
      .where(eq(workProcessSteps.workId, id))
      .orderBy(asc(workProcessSteps.position)),
    db
      .select()
      .from(workTechGroups)
      .where(eq(workTechGroups.workId, id))
      .orderBy(asc(workTechGroups.position)),
    db.select().from(workSections).where(eq(workSections.workId, id)),
    db
      .select({ id: workItems.id, slug: workItems.slug })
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
  ]);
  const techStack = await Promise.all(
    groups.map(async (g) => ({
      group: g.name,
      items: (
        await db
          .select({ value: workTechItems.value })
          .from(workTechItems)
          .where(eq(workTechItems.groupId, g.id))
          .orderBy(asc(workTechItems.position))
      ).map((x) => x.value),
    })),
  );
  return c.json({
    success: true,
    data: {
      ...item,
      categories,
      tags: tags.map((x) => x.value),
      results,
      stack: stack.map((x) => x.value),
      facts,
      services: services.map((x) => x.value),
      highlights,
      gallery,
      process,
      techStack,
      sections,
      related,
      siteIds: sites[0]?.siteIds ?? [],
      caseStudies: workCaseStudies,
    },
  });
});

r.patch('/:id', validate('param', idParam), validate('json', updateWorkSchema), async (c) => {
  const { id } = c.req.valid('param');
  const body = c.req.valid('json');
  await assertReferences(body.categoryIds, body.relatedIds, id);
  const [current] = await db
    .select({ status: workItems.status, pagePublished: workItems.pagePublished })
    .from(workItems)
    .where(eq(workItems.id, id));
  if (!current) throw notFound('Work item');
  const before = await Revalidation.collect('WORK', id);
  const { main, lists } = columns(body);
  const [row] = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(workItems)
      .set({ ...main, ...(body.hasPage === false ? { pagePublished: false } : {}), updatedAt: new Date() })
      .where(eq(workItems.id, id))
      .returning();
    if (!updated) throw notFound('Work item');
    await writeLists(tx, id, lists);
    return [updated];
  });
  if (current.status === 'published' || row.status === 'published' || current.pagePublished) {
    Revalidation.dispatch(Revalidation.merge(before, await Revalidation.collect('WORK', id)), 'work.update');
  }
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
      .select({ id: workItems.id, status: workItems.status, pagePublished: workItems.pagePublished })
      .from(workItems)
      .where(eq(workItems.id, id));
    if (!exists) throw notFound('Work item');
    const before = await Revalidation.collect('WORK', id);
    const { after } = await setSites('WORK', id, c.req.valid('json').siteIds);
    if (exists.status === 'published' || exists.pagePublished)
      Revalidation.dispatch(Revalidation.merge(before, await Revalidation.collect('WORK', id)), 'work.sites');
    return c.json({ success: true, data: { siteIds: after } });
  },
);

r.post('/:id/publish', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const [current] = await db.select().from(workItems).where(eq(workItems.id, id));
  if (!current) throw notFound('Work item');
  if (current.visualKind === 'image' && (!current.visualSrc || !current.visualAlt)) {
    throw badRequest('Add the card image URL and alt text before publishing');
  }
  if (current.visualKind === 'mockup' && !current.mockup) {
    throw badRequest('Choose a mockup before publishing');
  }
  if (current.hasPage) {
    const [categoryCount] = await db
      .select({ total: count() })
      .from(workItemCategories)
      .where(eq(workItemCategories.workId, id));
    if (!categoryCount?.total) throw badRequest('Choose at least one Work category before publishing');
  }
  const [row] = await db
    .update(workItems)
    .set({ status: 'published', updatedAt: new Date() })
    .where(eq(workItems.id, id))
    .returning();
  if (!row) throw notFound('Work item');
  Revalidation.dispatch(await Revalidation.collect('WORK', id), 'work.publish');
  return c.json({ success: true, data: row });
});
r.post('/:id/unpublish', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const row = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(workItems)
      .set({ status: 'draft', updatedAt: new Date() })
      .where(eq(workItems.id, id))
      .returning();
    // offline: it gives up its Featured and home page places on every website
    if (updated) await unfeature(tx, 'WORK', id);
    return updated;
  });
  if (!row) throw notFound('Work item');
  Revalidation.dispatch(await Revalidation.collect('WORK', id), 'work.unpublish');
  return c.json({ success: true, data: row });
});
r.post('/:id/archive', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const row = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(workItems)
      .set({ status: 'archived', updatedAt: new Date() })
      .where(eq(workItems.id, id))
      .returning();
    // offline: it gives up its Featured and home page places on every website
    if (updated) await unfeature(tx, 'WORK', id);
    return updated;
  });
  if (!row) throw notFound('Work item');
  Revalidation.dispatch(await Revalidation.collect('WORK', id), 'work.archive');
  return c.json({ success: true, data: row });
});

r.post('/:id/page/publish', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const [current] = await db.select().from(workItems).where(eq(workItems.id, id));
  if (!current) throw notFound('Work item');
  if (!current.hasPage) throw badRequest('Enable the detail page before publishing it');

  const [facts, results, services, highlights, gallery, process] = await Promise.all([
    db.select({ total: count() }).from(workFacts).where(eq(workFacts.workId, id)),
    db.select({ total: count() }).from(workResults).where(eq(workResults.workId, id)),
    db.select({ total: count() }).from(workServices).where(eq(workServices.workId, id)),
    db.select({ total: count() }).from(workHighlights).where(eq(workHighlights.workId, id)),
    db.select({ total: count() }).from(workGalleryItems).where(eq(workGalleryItems.workId, id)),
    db.select({ total: count() }).from(workProcessSteps).where(eq(workProcessSteps.workId, id)),
  ]);
  const hasOverview = [current.challenge, current.solution, current.outcome].some((v) => v?.trim());
  const hasLists = [facts, results, services, highlights, gallery, process].some(
    (rows) => (rows[0]?.total ?? 0) > 0,
  );
  if (!hasOverview && !hasLists)
    throw badRequest('Add content to at least one detail page section before publishing the page');

  const [row] = await db
    .update(workItems)
    .set({ pagePublished: true, updatedAt: new Date() })
    .where(eq(workItems.id, id))
    .returning();
  if (!row) throw notFound('Work item');
  if (row.status === 'published')
    Revalidation.dispatch(await Revalidation.collect('WORK', id), 'work.page-publish');
  return c.json({ success: true, data: row });
});

r.post('/:id/page/unpublish', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const [row] = await db
    .update(workItems)
    .set({ pagePublished: false, updatedAt: new Date() })
    .where(eq(workItems.id, id))
    .returning();
  if (!row) throw notFound('Work item');
  if (row.status === 'published')
    Revalidation.dispatch(await Revalidation.collect('WORK', id), 'work.page-unpublish');
  return c.json({ success: true, data: row });
});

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
