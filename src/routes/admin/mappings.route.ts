import { Hono } from 'hono';
import { and, asc, count, desc, eq, getTableColumns, inArray, max, sql } from 'drizzle-orm';
import { db } from '../../config/db';
import {
  caseStudies,
  contentSiteMappings as m,
  serviceCategories,
  services,
  sites,
  solutionGroups,
  solutions,
  insights,
  workItems,
  reviews,
  REVIEW_FEATURED_LIMIT,
  WORK_FEATURED_LIMIT,
  SERVICE_CATEGORY_FEATURED_LIMIT,
  INSIGHT_HOME_LIMIT,
  INSIGHT_PICK_LIMIT,
  type EntityType,
} from '../../db/schema';
import { AppError, badRequest, notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { keyOf, keysetPage, keysOf, type KeysetSpec } from '../../lib/keyset';
import { requireRole } from '../../middlewares/rbac';
import { idParam } from '../../validators/common.validator';
import {
  attachSchema,
  bulkAttachSchema,
  mappingListQuery,
  moveSchema,
  reorderSchema,
  updateMappingSchema,
} from '../../validators/mapping.validator';
import { entityExists, entityStatus, entityTable, mappingIsLive } from '../../services/entity.service';
import {
  allTagsFor,
  Revalidation,
  type RevalTarget,
  SOLUTION_LIST_TAGS,
  SERVICE_LIST_TAGS,
  tagsForEntity,
} from '../../services/revalidation.service';
import type { AppEnv } from '../../types';

const r = new Hono<AppEnv>();
r.use('*', requireRole('CONTENT_WRITER'));

// the frontend cache tags of each list (its order changed)
const LIST_TAGS: Record<EntityType, string[]> = {
  SERVICE: SERVICE_LIST_TAGS,
  CASE_STUDY: ['case-studies'],
  SERVICE_CATEGORY: SERVICE_LIST_TAGS,
  SOLUTION_GROUP: ['solution-groups', 'solution-pages', 'bootstrap'],
  SOLUTION: SOLUTION_LIST_TAGS,
  INSIGHT: ['insights', 'home-insights'],
  WORK: ['work', 'work-categories'],
  REVIEW: ['reviews'],
};

/** What to refresh when one mapping changes: only its own website */
async function targetFor(type: EntityType, entityId: string, siteId: string): Promise<RevalTarget> {
  return { siteIds: [siteId], tags: await tagsForEntity(type, entityId) };
}

async function assertSite(siteId: string) {
  const [s] = await db.select({ id: sites.id }).from(sites).where(eq(sites.id, siteId));
  if (!s) throw notFound('Site');
}

/** How many items one website may switch on, per switch and type; a type not listed has no limit */
const LIMITS: Record<
  'isFeatured' | 'isOnHome',
  Partial<Record<EntityType, { max: number; message: string }>>
> = {
  isFeatured: {
    // reviews: the featured ones are the home page reviews
    REVIEW: {
      max: REVIEW_FEATURED_LIMIT,
      message: `At most ${REVIEW_FEATURED_LIMIT} reviews can be featured on one website (its home page). Turn one off first.`,
    },
    // main services: the featured ones are the home page's service cards
    SERVICE_CATEGORY: {
      max: SERVICE_CATEGORY_FEATURED_LIMIT,
      message: `At most ${SERVICE_CATEGORY_FEATURED_LIMIT} service categories can be featured on one website (its home page). Turn one off first.`,
    },
    // work: the featured projects are the home page's "Selected work"
    WORK: {
      max: WORK_FEATURED_LIMIT,
      message: `At most ${WORK_FEATURED_LIMIT} projects can be featured on one website (its home page). Turn one off first.`,
    },
    // insights: featured is the Editor's pick, the big card at the top of /insights
    INSIGHT: {
      max: INSIGHT_PICK_LIMIT,
      message: `Only ${INSIGHT_PICK_LIMIT} article can be the Editor's pick on one website. Turn the other one off first.`,
    },
  },
  isOnHome: {
    INSIGHT: {
      max: INSIGHT_HOME_LIMIT,
      message: `At most ${INSIGHT_HOME_LIMIT} articles can be on the home page of one website. Turn one off first.`,
    },
  },
};
const LIMIT_CODE = { isFeatured: 'FEATURED_LIMIT', isOnHome: 'HOME_LIMIT' } as const;

/** What one item of each type is called in a message */
const NOUN: Record<EntityType, string> = {
  SERVICE: 'services',
  SERVICE_CATEGORY: 'service categories',
  CASE_STUDY: 'case studies',
  SOLUTION_GROUP: 'solution categories',
  SOLUTION: 'solutions',
  INSIGHT: 'articles',
  WORK: 'work items',
  REVIEW: 'reviews',
};
/** What each switch is called on each list (Mappings shows the same words) */
const switchName = (type: EntityType, flag: 'isFeatured' | 'isOnHome') =>
  flag === 'isOnHome'
    ? 'on the home page'
    : type === 'INSIGHT'
      ? "the Editor's pick"
      : type === 'SOLUTION'
        ? 'Most requested'
        : type === 'SOLUTION_GROUP' || type === 'REVIEW'
          ? 'on the home page'
          : 'featured';

/**
 * Before switching one on: is it live, and is there room left on this website? Not live (a draft or
 * archived) → 400 on the switch's path: a draft would hold the place and show nowhere. One more past the
 * limit → 400 FEATURED_LIMIT (Featured / Editor's pick) or HOME_LIMIT (insights on the home page); this
 * entity itself does not count, and neither does an item that is not live.
 * Only insights have the home page switch: on any other type it is 400.
 */
async function assertRoom(
  siteId: string,
  type: EntityType,
  entityId: string,
  flag: 'isFeatured' | 'isOnHome',
) {
  if (flag === 'isOnHome' && type !== 'INSIGHT')
    throw badRequest('Only insights can be put on the home page here', [
      { path: 'isOnHome', message: 'Only for insights' },
    ]);
  const status = await entityStatus(type, entityId);
  if (status && status !== 'published') {
    const where = switchName(type, flag);
    const noun = NOUN[type];
    throw badRequest(`Put it live first: only live ${noun} can be ${where}`, [
      { path: flag, message: `Only live ${noun} can be ${where}` },
    ]);
  }
  const limit = LIMITS[flag][type];
  if (!limit) return;
  const [row] = await db
    .select({ n: count() })
    .from(m)
    .where(
      and(
        eq(m.siteId, siteId),
        eq(m.entityType, type),
        eq(m[flag], true),
        sql`${m.entityId} <> ${entityId}`,
        // the places held by live items only (an older draft row never blocks one)
        mappingIsLive(type),
      ),
    );
  if (Number(row?.n ?? 0) >= limit.max) throw new AppError(400, LIMIT_CODE[flag], limit.message);
}

/** The switches this request turns on, each checked for room */
async function assertRooms(
  siteId: string,
  type: EntityType,
  entityId: string,
  body: { isFeatured?: boolean; isOnHome?: boolean },
) {
  if (body.isFeatured) await assertRoom(siteId, type, entityId, 'isFeatured');
  if (body.isOnHome) await assertRoom(siteId, type, entityId, 'isOnHome');
}

/** Which of these ids exist as content of this type */
async function existingIds(type: EntityType, ids: string[]) {
  const t = entityTable(type);
  const rows = await db.select({ id: t.id }).from(t.table).where(inArray(t.id, ids));
  return new Set(rows.map((row) => row.id as string));
}

// The website's order: by type, then display_order, then id (two rows may share an order number).
// ORDER BY (entity_type, display_order) comes straight from the idx_site_type_order index.
const mappingSpec: KeysetSpec = {
  sig: 'mappings',
  keys: [keyOf(m.entityType, 'asc'), keyOf(m.displayOrder, 'asc'), keyOf(m.id, 'asc')],
};

/** How many live items hold each switch on this website (the limits count the same way) */
async function switchCounts(siteId: string, type: EntityType) {
  const [row] = await db
    .select({
      featured: sql<number>`count(*) filter (where ${m.isFeatured})::int`,
      onHome: sql<number>`count(*) filter (where ${m.isOnHome})::int`,
    })
    .from(m)
    .where(and(eq(m.siteId, siteId), eq(m.entityType, type), mappingIsLive(type)));
  return { featured: row?.featured ?? 0, onHome: row?.onHome ?? 0 };
}

// GET /admin/mappings?siteId=…&entityType=SERVICE&cursor=&limit=20&entityIds=
// meta.counts (with entityType): how many live items are Featured / On the home page, for "2 of 6 now"
r.get('/', validate('query', mappingListQuery), async (c) => {
  const { siteId, entityType, entityIds, cursor, limit } = c.req.valid('query');
  const where = and(
    eq(m.siteId, siteId),
    entityType ? eq(m.entityType, entityType) : undefined,
    entityIds ? (entityIds.length ? inArray(m.entityId, entityIds) : sql`false`) : undefined,
  );
  const [page, totalRes, counts] = await Promise.all([
    keysetPage(mappingSpec, { cursor, limit }, (p) =>
      db
        .select({
          __key: keysOf(mappingSpec),
          ...getTableColumns(m),
          serviceTitle: services.title,
          serviceSlug: services.slug,
          caseStudyTitle: caseStudies.headline,
          caseStudySlug: caseStudies.slug,
          categoryName: serviceCategories.name,
          categorySlug: serviceCategories.slug,
          groupLabel: solutionGroups.label,
          groupSlug: solutionGroups.slug,
          solutionName: solutions.name,
          solutionSlug: solutions.slug,
          insightTitle: insights.title,
          insightSlug: insights.slug,
          workTitle: workItems.title,
          workSlug: workItems.slug,
          reviewName: reviews.name,
          // draft / published / archived: only live items can be switched on
          status: sql<
            string | null
          >`coalesce(${services.status}, ${caseStudies.status}, ${serviceCategories.status}, ${solutionGroups.status}, ${solutions.status}, ${insights.status}, ${workItems.status}, ${reviews.status})::text`,
        })
        .from(m)
        .leftJoin(services, and(eq(m.entityType, 'SERVICE'), eq(services.id, m.entityId)))
        .leftJoin(caseStudies, and(eq(m.entityType, 'CASE_STUDY'), eq(caseStudies.id, m.entityId)))
        .leftJoin(
          serviceCategories,
          and(eq(m.entityType, 'SERVICE_CATEGORY'), eq(serviceCategories.id, m.entityId)),
        )
        .leftJoin(solutionGroups, and(eq(m.entityType, 'SOLUTION_GROUP'), eq(solutionGroups.id, m.entityId)))
        .leftJoin(solutions, and(eq(m.entityType, 'SOLUTION'), eq(solutions.id, m.entityId)))
        .leftJoin(insights, and(eq(m.entityType, 'INSIGHT'), eq(insights.id, m.entityId)))
        .leftJoin(workItems, and(eq(m.entityType, 'WORK'), eq(workItems.id, m.entityId)))
        .leftJoin(reviews, and(eq(m.entityType, 'REVIEW'), eq(reviews.id, m.entityId)))
        .where(and(where, p.where))
        .orderBy(...p.orderBy)
        .limit(p.limit),
    ),
    db.select({ total: count() }).from(m).where(where),
    entityType ? switchCounts(siteId, entityType) : undefined,
  ]);
  const data = page.data.map(
    ({
      serviceTitle,
      serviceSlug,
      caseStudyTitle,
      caseStudySlug,
      categoryName,
      categorySlug,
      groupLabel,
      groupSlug,
      solutionName,
      solutionSlug,
      insightTitle,
      insightSlug,
      workTitle,
      workSlug,
      reviewName,
      status,
      ...row
    }) => ({
      ...row,
      entity: {
        status,
        title:
          serviceTitle ??
          caseStudyTitle ??
          categoryName ??
          groupLabel ??
          solutionName ??
          insightTitle ??
          workTitle ??
          reviewName,
        slug:
          serviceSlug ??
          caseStudySlug ??
          categorySlug ??
          groupSlug ??
          solutionSlug ??
          insightSlug ??
          workSlug ??
          null,
      },
    }),
  );
  return c.json({
    success: true,
    data,
    meta: { limit, total: totalRes[0]?.total ?? 0, ...page.cursors, ...(counts ? { counts } : {}) },
  });
});

// POST /admin/mappings — attach one (already attached → update its order / featured)
r.post('/', validate('json', attachSchema), async (c) => {
  const body = c.req.valid('json');
  await assertSite(body.siteId);
  if (!(await entityExists(body.entityType, body.entityId)))
    throw badRequest(`${body.entityType} ${body.entityId} does not exist`);
  await assertRooms(body.siteId, body.entityType, body.entityId, body);
  const [row] = await db
    .insert(m)
    .values({
      ...body,
      displayOrder: body.displayOrder ?? 0,
      isFeatured: body.isFeatured ?? false,
      isOnHome: body.isOnHome ?? false,
    })
    .onConflictDoUpdate({
      target: [m.siteId, m.entityType, m.entityId],
      set: {
        ...(body.displayOrder !== undefined ? { displayOrder: body.displayOrder } : {}),
        ...(body.isFeatured !== undefined ? { isFeatured: body.isFeatured } : {}),
        ...(body.isOnHome !== undefined ? { isOnHome: body.isOnHome } : {}),
        siteId: body.siteId, // Drizzle refuses an empty set, so one no-op field
      },
    })
    .returning();
  Revalidation.dispatch(await targetFor(body.entityType, body.entityId, body.siteId), 'mapping.attach');
  return c.json({ success: true, data: row }, 201);
});

// POST /admin/mappings/bulk — attach many at the end of the list (already attached → skipped).
// All or nothing: one unknown id → 400 and nothing is saved.
r.post('/bulk', validate('json', bulkAttachSchema), async (c) => {
  const { siteId, entityType, entityIds } = c.req.valid('json');
  await assertSite(siteId);
  const existing = await existingIds(entityType, entityIds);
  const missing = entityIds.filter((id) => !existing.has(id));
  if (missing.length) throw badRequest('Some entityIds do not exist — nothing was saved', { missing });

  const scope = and(eq(m.siteId, siteId), eq(m.entityType, entityType));
  const inserted = await db.transaction(async (tx) => {
    const [maxRow, attached] = await Promise.all([
      tx
        .select({ v: max(m.displayOrder) })
        .from(m)
        .where(scope),
      tx
        .select({ entityId: m.entityId })
        .from(m)
        .where(and(scope, inArray(m.entityId, entityIds))),
    ]);
    // number only the new ones, so a skipped id leaves no gap in the order
    const have = new Set(attached.map((a) => a.entityId));
    const fresh = entityIds.filter((id) => !have.has(id));
    if (!fresh.length) return [];
    const start = (maxRow[0]?.v ?? 0) + 1;
    return tx
      .insert(m)
      .values(fresh.map((entityId, i) => ({ siteId, entityType, entityId, displayOrder: start + i })))
      .onConflictDoNothing() // a parallel request attached it meanwhile
      .returning({ id: m.id });
  });
  // many pages at once: refresh the whole site
  if (inserted.length)
    Revalidation.dispatch({ siteIds: [siteId], tags: await allTagsFor(siteId) }, 'mapping.bulk-attach');
  return c.json(
    {
      success: true,
      data: {
        requested: entityIds.length,
        attached: inserted.length,
        skipped: entityIds.length - inserted.length,
      },
    },
    201,
  );
});

// PUT /admin/mappings/reorder — the order of entityIds becomes displayOrder 1, 2, 3 …
// Every id must already be attached to this site, or nothing changes (400).
r.put('/reorder', validate('json', reorderSchema), async (c) => {
  const { siteId, entityType, entityIds } = c.req.valid('json');
  const scope = and(eq(m.siteId, siteId), eq(m.entityType, entityType));
  const attached = await db
    .select({ entityId: m.entityId })
    .from(m)
    .where(and(scope, inArray(m.entityId, entityIds)));
  const have = new Set(attached.map((a) => a.entityId));
  const missing = entityIds.filter((id) => !have.has(id));
  if (missing.length)
    throw badRequest('Some entityIds are not attached to this site — nothing was changed', { missing });

  // one UPDATE … FROM (VALUES (id, order), …) instead of one query per row
  const values = sql.join(
    entityIds.map((id, i) => sql`(${id}::uuid, ${i + 1}::int)`),
    sql`, `,
  );
  await db.execute(sql`
    UPDATE ${m} SET display_order = v.ord
    FROM (VALUES ${values}) AS v(entity_id, ord)
    WHERE ${m.siteId} = ${siteId} AND ${m.entityType} = ${entityType} AND ${m.entityId} = v.entity_id`);

  Revalidation.dispatch({ siteIds: [siteId], tags: LIST_TAGS[entityType] }, 'mapping.reorder');
  return c.json({ success: true, data: { reordered: entityIds.length } });
});

// POST /admin/mappings/:id/move { direction: 'up' | 'down' } — swap with the item just before or after it
// in this website's order, on whatever page it is. At the top (up) or the bottom (down): nothing changes.
r.post('/:id/move', validate('param', idParam), validate('json', moveSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { direction } = c.req.valid('json');
  const moved = await db.transaction(async (tx) => {
    const [cur] = await tx.select().from(m).where(eq(m.id, id)).for('update');
    if (!cur) throw notFound('Mapping');
    const scope = and(eq(m.siteId, cur.siteId), eq(m.entityType, cur.entityType));
    const up = direction === 'up';
    const [next] = await tx
      .select()
      .from(m)
      .where(
        and(
          scope,
          up
            ? sql`(${m.displayOrder}, ${m.id}) < (${cur.displayOrder}, ${cur.id}::uuid)`
            : sql`(${m.displayOrder}, ${m.id}) > (${cur.displayOrder}, ${cur.id}::uuid)`,
        ),
      )
      .orderBy(...(up ? [desc(m.displayOrder), desc(m.id)] : [asc(m.displayOrder), asc(m.id)]))
      .limit(1);
    if (!next) return null;
    let [a, b] = [cur.displayOrder, next.displayOrder];
    if (a === b) {
      // two items share a number (added one by one with no order): number the list 1, 2, 3 … first
      await tx.execute(sql`
        UPDATE ${m} SET display_order = v.ord
        FROM (SELECT id, row_number() OVER (ORDER BY display_order, id)::int AS ord FROM ${m}
              WHERE ${m.siteId} = ${cur.siteId} AND ${m.entityType} = ${cur.entityType}) AS v
        WHERE ${m.id} = v.id`);
      const fresh = await tx
        .select({ id: m.id, displayOrder: m.displayOrder })
        .from(m)
        .where(inArray(m.id, [cur.id, next.id]));
      a = fresh.find((x) => x.id === cur.id)!.displayOrder;
      b = fresh.find((x) => x.id === next.id)!.displayOrder;
    }
    await tx.update(m).set({ displayOrder: b }).where(eq(m.id, cur.id));
    await tx.update(m).set({ displayOrder: a }).where(eq(m.id, next.id));
    return cur;
  });
  if (moved)
    Revalidation.dispatch({ siteIds: [moved.siteId], tags: LIST_TAGS[moved.entityType] }, 'mapping.move');
  return c.json({ success: true, data: { moved: !!moved } });
});

// PATCH /admin/mappings/:id — displayOrder / isFeatured / isOnHome (insights)
r.patch('/:id', validate('param', idParam), validate('json', updateMappingSchema), async (c) => {
  const body = c.req.valid('json');
  const { id } = c.req.valid('param');
  if (body.isFeatured || body.isOnHome) {
    const [cur] = await db.select().from(m).where(eq(m.id, id));
    if (!cur) throw notFound('Mapping');
    await assertRooms(cur.siteId, cur.entityType, cur.entityId, body);
  }
  const [row] = await db.update(m).set(body).where(eq(m.id, id)).returning();
  if (!row) throw notFound('Mapping');
  Revalidation.dispatch(await targetFor(row.entityType, row.entityId, row.siteId), 'mapping.update');
  return c.json({ success: true, data: row });
});

// DELETE /admin/mappings/:id — detach: the content stays, it only leaves this site
r.delete('/:id', validate('param', idParam), async (c) => {
  const [row] = await db
    .delete(m)
    .where(eq(m.id, c.req.valid('param').id))
    .returning();
  if (!row) throw notFound('Mapping');
  Revalidation.dispatch(await targetFor(row.entityType, row.entityId, row.siteId), 'mapping.detach');
  return c.json({ success: true, data: { deleted: true } });
});

export default r;
