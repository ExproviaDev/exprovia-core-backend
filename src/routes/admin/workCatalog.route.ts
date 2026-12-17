import { Hono } from 'hono';
import { z } from 'zod';
import { asc, count, eq, getTableColumns, ilike, inArray, or, sql } from 'drizzle-orm';
import { db } from '../../config/db';
import {
  workItems,
  workSizes,
  workIntegrationGroups,
  workIntegrations,
  workItemIntegrations,
  workItemTechnologies,
  workTechnologies,
  workTechnologyAlternatives,
} from '../../db/schema';
import { AppError, badRequest, notFound } from '../../lib/errors';
import { likePattern } from '../../lib/pagination';
import { validate } from '../../lib/validate';
import { requireRole } from '../../middlewares/rbac';
import { Revalidation } from '../../services/revalidation.service';
import { idParam } from '../../validators/common.validator';
import {
  catalogListQuery,
  updateWorkIntegrationGroupSchema,
  updateWorkIntegrationSchema,
  updateWorkSizeSchema,
  updateWorkTechnologySchema,
  workIntegrationGroupSchema,
  workIntegrationSchema,
  workSizeSchema,
  workTechnologySchema,
} from '../../validators/work.validator';
import type { AppEnv } from '../../types';

/*
 * The Work catalog: project sizes, technologies (platforms and "built with"), plugins and the stages plugins
 * are grouped in. Each entry is written once and picked on many projects, so a change refreshes every
 * project page that shows it. An entry still picked on a project cannot be deleted (409 IN_USE).
 */

const reorderBody = z.object({ ids: z.array(z.string().uuid()).min(1) });

/** The projects that pick these entries (for revalidation) */
const workIdsOf = async (
  join: typeof workItemTechnologies | typeof workItemIntegrations,
  column: typeof workItemTechnologies.technologyId | typeof workItemIntegrations.integrationId,
  ids: string[],
) =>
  (await db.selectDistinct({ workId: join.workId }).from(join).where(inArray(column, ids))).map(
    (x) => x.workId,
  );

async function refreshWorks(workIds: string[], reason: string) {
  if (!workIds.length) return;
  Revalidation.dispatch(await Revalidation.collectWorks(workIds), reason);
}

/** 409 when a project still picks it */
async function assertUnused(
  join: typeof workItemTechnologies | typeof workItemIntegrations,
  column: typeof workItemTechnologies.technologyId | typeof workItemIntegrations.integrationId,
  id: string,
  what: string,
) {
  const [used] = await db.select({ total: count() }).from(join).where(eq(column, id));
  if ((used?.total ?? 0) > 0)
    throw new AppError(
      409,
      'IN_USE',
      `This ${what} is picked on ${used!.total} project(s). Remove it there first.`,
    );
}

/** PUT /reorder for a catalog with a position column: every id exactly once */
async function reorder(table: typeof workIntegrationGroups | typeof workSizes, ids: string[], what: string) {
  const rows = await db.select({ id: table.id }).from(table);
  if (
    rows.length !== ids.length ||
    new Set(ids).size !== ids.length ||
    rows.some((row) => !ids.includes(row.id))
  )
    throw new AppError(400, 'INVALID_ORDER', `Send every ${what} id exactly once`);
  const values = sql.join(
    ids.map((id, position) => sql`(${id}::uuid, ${position}::int)`),
    sql`, `,
  );
  await db.execute(
    sql`UPDATE ${table} SET position = v.ord, updated_at = now() FROM (VALUES ${values}) AS v(id, ord) WHERE ${table.id} = v.id`,
  );
}

// ── Project sizes ────────────────────────────────────────────────────────────────────────────

export const sizesRoute = new Hono<AppEnv>();
sizesRoute.use('*', requireRole('CONTENT_WRITER'));

/** The projects whose size (from or to) is this one */
const usesSize = (id: string) => or(eq(workItems.sizeFromId, id), eq(workItems.sizeToId, id));
const workIdsOfSize = async (id: string) =>
  (await db.select({ id: workItems.id }).from(workItems).where(usesSize(id))).map((x) => x.id);

sizesRoute.get('/', async (c) => {
  const used = db
    .select({
      id: workItems.id,
      sizeId: sql<string>`unnest(array[${workItems.sizeFromId}, ${workItems.sizeToId}])`.as('size_id'),
    })
    .from(workItems)
    .as('used');
  const data = await db
    .select({ ...getTableColumns(workSizes), workCount: sql<number>`count(distinct ${used.id})::int` })
    .from(workSizes)
    .leftJoin(used, eq(used.sizeId, workSizes.id))
    .groupBy(workSizes.id)
    .orderBy(asc(workSizes.position), asc(workSizes.name));
  return c.json({ success: true, data });
});

sizesRoute.get('/:id', validate('param', idParam), async (c) => {
  const [row] = await db
    .select()
    .from(workSizes)
    .where(eq(workSizes.id, c.req.valid('param').id));
  if (!row) throw notFound('Size');
  return c.json({ success: true, data: row });
});

sizesRoute.post('/', validate('json', workSizeSchema), async (c) => {
  const [last] = await db.select({ n: count() }).from(workSizes);
  const [row] = await db
    .insert(workSizes)
    .values({ ...c.req.valid('json'), position: Number(last?.n ?? 0) })
    .returning();
  return c.json({ success: true, data: row }, 201);
});

sizesRoute.patch('/:id', validate('param', idParam), validate('json', updateWorkSizeSchema), async (c) => {
  const { id } = c.req.valid('param');
  const [row] = await db
    .update(workSizes)
    .set({ ...c.req.valid('json'), updatedAt: new Date() })
    .where(eq(workSizes.id, id))
    .returning();
  if (!row) throw notFound('Size');
  await refreshWorks(await workIdsOfSize(id), 'work_size.update');
  return c.json({ success: true, data: row });
});

// a new order changes every meter: refresh every project that has a size
sizesRoute.put('/reorder', validate('json', reorderBody), async (c) => {
  const { ids } = c.req.valid('json');
  await reorder(workSizes, ids, 'size');
  const sized = await db
    .select({ id: workItems.id })
    .from(workItems)
    .where(or(sql`${workItems.sizeFromId} is not null`, sql`${workItems.sizeToId} is not null`));
  await refreshWorks(
    sized.map((x) => x.id),
    'work_size.reorder',
  );
  return c.json({ success: true, data: { reordered: ids.length } });
});

sizesRoute.delete('/:id', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const used = await workIdsOfSize(id);
  if (used.length)
    throw new AppError(
      409,
      'IN_USE',
      `This size is picked on ${used.length} project(s). Change it there first.`,
    );
  const [row] = await db.delete(workSizes).where(eq(workSizes.id, id)).returning({ id: workSizes.id });
  if (!row) throw notFound('Size');
  return c.json({ success: true, data: { deleted: true } });
});

// ── Technologies ─────────────────────────────────────────────────────────────────────────────

export const technologiesRoute = new Hono<AppEnv>();
technologiesRoute.use('*', requireRole('CONTENT_WRITER'));

const alternativesOf = async (id: string) =>
  (
    await db
      .select({ name: workTechnologyAlternatives.name })
      .from(workTechnologyAlternatives)
      .where(eq(workTechnologyAlternatives.technologyId, id))
      .orderBy(asc(workTechnologyAlternatives.position))
  ).map((x) => x.name);

technologiesRoute.get('/', validate('query', catalogListQuery), async (c) => {
  const { q } = c.req.valid('query');
  const data = await db
    .select({ ...getTableColumns(workTechnologies), workCount: count(workItemTechnologies.workId) })
    .from(workTechnologies)
    .leftJoin(workItemTechnologies, eq(workItemTechnologies.technologyId, workTechnologies.id))
    .where(
      q
        ? or(
            ilike(workTechnologies.name, likePattern(q)),
            ilike(workTechnologies.slug, likePattern(q)),
            ilike(workTechnologies.layer, likePattern(q)),
          )
        : undefined,
    )
    .groupBy(workTechnologies.id)
    .orderBy(asc(workTechnologies.name));
  // "compared with" too: a project that picks one starts with this text
  const alternatives = data.length
    ? await db
        .select({
          technologyId: workTechnologyAlternatives.technologyId,
          name: workTechnologyAlternatives.name,
        })
        .from(workTechnologyAlternatives)
        .where(
          inArray(
            workTechnologyAlternatives.technologyId,
            data.map((t) => t.id),
          ),
        )
        .orderBy(asc(workTechnologyAlternatives.position))
    : [];
  return c.json({
    success: true,
    data: data.map((t) => ({
      ...t,
      alternatives: alternatives.filter((x) => x.technologyId === t.id).map((x) => x.name),
    })),
  });
});

technologiesRoute.get('/:id', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const [row] = await db.select().from(workTechnologies).where(eq(workTechnologies.id, id));
  if (!row) throw notFound('Technology');
  return c.json({ success: true, data: { ...row, alternatives: await alternativesOf(id) } });
});

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
async function writeAlternatives(tx: Tx, id: string, names: string[] | undefined) {
  if (!names) return;
  await tx.delete(workTechnologyAlternatives).where(eq(workTechnologyAlternatives.technologyId, id));
  if (names.length)
    await tx
      .insert(workTechnologyAlternatives)
      .values(names.map((name, position) => ({ technologyId: id, name, position })));
}

technologiesRoute.post('/', validate('json', workTechnologySchema), async (c) => {
  const { alternatives, ...main } = c.req.valid('json');
  const row = await db.transaction(async (tx) => {
    const [created] = await tx.insert(workTechnologies).values(main).returning();
    if (!created) throw new Error('Technology insert did not return a row');
    await writeAlternatives(tx, created.id, alternatives);
    return created;
  });
  return c.json({ success: true, data: { ...row, alternatives } }, 201);
});

technologiesRoute.patch(
  '/:id',
  validate('param', idParam),
  validate('json', updateWorkTechnologySchema),
  async (c) => {
    const { id } = c.req.valid('param');
    const { alternatives, ...main } = c.req.valid('json');
    const row = await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(workTechnologies)
        .set({ ...main, updatedAt: new Date() })
        .where(eq(workTechnologies.id, id))
        .returning();
      if (!updated) throw notFound('Technology');
      await writeAlternatives(tx, id, alternatives);
      return updated;
    });
    await refreshWorks(
      await workIdsOf(workItemTechnologies, workItemTechnologies.technologyId, [id]),
      'work_technology.update',
    );
    return c.json({ success: true, data: { ...row, alternatives: await alternativesOf(id) } });
  },
);

technologiesRoute.delete('/:id', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  await assertUnused(workItemTechnologies, workItemTechnologies.technologyId, id, 'technology');
  const [row] = await db
    .delete(workTechnologies)
    .where(eq(workTechnologies.id, id))
    .returning({ id: workTechnologies.id });
  if (!row) throw notFound('Technology');
  return c.json({ success: true, data: { deleted: true } });
});

// ── Plugin stages (integration groups) ───────────────────────────────────────────────────────

export const integrationGroupsRoute = new Hono<AppEnv>();
integrationGroupsRoute.use('*', requireRole('CONTENT_WRITER'));

/** The projects that pick a plugin of these stages */
const workIdsOfGroups = async (groupIds: string[]) =>
  (
    await db
      .selectDistinct({ workId: workItemIntegrations.workId })
      .from(workItemIntegrations)
      .innerJoin(workIntegrations, eq(workIntegrations.id, workItemIntegrations.integrationId))
      .where(inArray(workIntegrations.groupId, groupIds))
  ).map((x) => x.workId);

integrationGroupsRoute.get('/', async (c) => {
  const data = await db
    .select({ ...getTableColumns(workIntegrationGroups), integrationCount: count(workIntegrations.id) })
    .from(workIntegrationGroups)
    .leftJoin(workIntegrations, eq(workIntegrations.groupId, workIntegrationGroups.id))
    .groupBy(workIntegrationGroups.id)
    .orderBy(asc(workIntegrationGroups.position), asc(workIntegrationGroups.name));
  return c.json({ success: true, data });
});

integrationGroupsRoute.get('/:id', validate('param', idParam), async (c) => {
  const [row] = await db
    .select()
    .from(workIntegrationGroups)
    .where(eq(workIntegrationGroups.id, c.req.valid('param').id));
  if (!row) throw notFound('Plugin stage');
  return c.json({ success: true, data: row });
});

integrationGroupsRoute.post('/', validate('json', workIntegrationGroupSchema), async (c) => {
  const [last] = await db.select({ n: count() }).from(workIntegrationGroups);
  const [row] = await db
    .insert(workIntegrationGroups)
    .values({ ...c.req.valid('json'), position: Number(last?.n ?? 0) })
    .returning();
  return c.json({ success: true, data: row }, 201);
});

integrationGroupsRoute.patch(
  '/:id',
  validate('param', idParam),
  validate('json', updateWorkIntegrationGroupSchema),
  async (c) => {
    const { id } = c.req.valid('param');
    const [row] = await db
      .update(workIntegrationGroups)
      .set({ ...c.req.valid('json'), updatedAt: new Date() })
      .where(eq(workIntegrationGroups.id, id))
      .returning();
    if (!row) throw notFound('Plugin stage');
    await refreshWorks(await workIdsOfGroups([id]), 'work_integration_group.update');
    return c.json({ success: true, data: row });
  },
);

integrationGroupsRoute.put('/reorder', validate('json', reorderBody), async (c) => {
  const { ids } = c.req.valid('json');
  await reorder(workIntegrationGroups, ids, 'stage');
  await refreshWorks(await workIdsOfGroups(ids), 'work_integration_group.reorder');
  return c.json({ success: true, data: { reordered: ids.length } });
});

// Its plugins stay: they move to "More tools"
integrationGroupsRoute.delete('/:id', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const workIds = await workIdsOfGroups([id]);
  const [row] = await db
    .delete(workIntegrationGroups)
    .where(eq(workIntegrationGroups.id, id))
    .returning({ id: workIntegrationGroups.id });
  if (!row) throw notFound('Plugin stage');
  await refreshWorks(workIds, 'work_integration_group.delete');
  return c.json({ success: true, data: { deleted: true } });
});

// ── Plugins (integrations) ───────────────────────────────────────────────────────────────────

export const integrationsRoute = new Hono<AppEnv>();
integrationsRoute.use('*', requireRole('CONTENT_WRITER'));

async function assertGroup(groupId: string | null | undefined) {
  if (!groupId) return;
  const [g] = await db
    .select({ id: workIntegrationGroups.id })
    .from(workIntegrationGroups)
    .where(eq(workIntegrationGroups.id, groupId));
  if (!g) throw badRequest('No such stage', [{ path: 'groupId', message: 'Pick a stage from the list' }]);
}

integrationsRoute.get('/', validate('query', catalogListQuery), async (c) => {
  const { q } = c.req.valid('query');
  const data = await db
    .select({
      ...getTableColumns(workIntegrations),
      groupName: workIntegrationGroups.name,
      workCount: count(workItemIntegrations.workId),
    })
    .from(workIntegrations)
    .leftJoin(workIntegrationGroups, eq(workIntegrationGroups.id, workIntegrations.groupId))
    .leftJoin(workItemIntegrations, eq(workItemIntegrations.integrationId, workIntegrations.id))
    .where(
      q
        ? or(ilike(workIntegrations.name, likePattern(q)), ilike(workIntegrations.slug, likePattern(q)))
        : undefined,
    )
    .groupBy(workIntegrations.id, workIntegrationGroups.name)
    .orderBy(asc(workIntegrations.name));
  return c.json({ success: true, data });
});

integrationsRoute.get('/:id', validate('param', idParam), async (c) => {
  const [row] = await db
    .select()
    .from(workIntegrations)
    .where(eq(workIntegrations.id, c.req.valid('param').id));
  if (!row) throw notFound('Plugin');
  return c.json({ success: true, data: row });
});

integrationsRoute.post('/', validate('json', workIntegrationSchema), async (c) => {
  const body = c.req.valid('json');
  await assertGroup(body.groupId);
  const [row] = await db.insert(workIntegrations).values(body).returning();
  return c.json({ success: true, data: row }, 201);
});

integrationsRoute.patch(
  '/:id',
  validate('param', idParam),
  validate('json', updateWorkIntegrationSchema),
  async (c) => {
    const { id } = c.req.valid('param');
    const body = c.req.valid('json');
    await assertGroup(body.groupId);
    const [row] = await db
      .update(workIntegrations)
      .set({ ...body, updatedAt: new Date() })
      .where(eq(workIntegrations.id, id))
      .returning();
    if (!row) throw notFound('Plugin');
    await refreshWorks(
      await workIdsOf(workItemIntegrations, workItemIntegrations.integrationId, [id]),
      'work_integration.update',
    );
    return c.json({ success: true, data: row });
  },
);

integrationsRoute.delete('/:id', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  await assertUnused(workItemIntegrations, workItemIntegrations.integrationId, id, 'plugin');
  const [row] = await db
    .delete(workIntegrations)
    .where(eq(workIntegrations.id, id))
    .returning({ id: workIntegrations.id });
  if (!row) throw notFound('Plugin');
  return c.json({ success: true, data: { deleted: true } });
});
