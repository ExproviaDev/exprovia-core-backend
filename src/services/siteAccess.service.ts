import { and, eq, getTableName, inArray, max, notInArray, sql, type Column, type SQL } from 'drizzle-orm';
import { db } from '../config/db';
import { contentSiteMappings as m, sites, type EntityType } from '../db/schema';
import { AppError, badRequest } from '../lib/errors';

/** "table"."column" — drizzle leaves the table out in a one-table query, and inside the
 *  subqueries below a bare "id" would mean the mapping row's own id */
const qualified = (col: Column) =>
  sql`${sql.identifier(getTableName(col.table))}.${sql.identifier(col.name)}`;

/**
 * Which websites show a main service (category):
 * - no site picked → every site (as before this rule existed);
 * - some sites picked → only those. Its services are then hidden everywhere else, even if they are mapped there.
 * A service still needs its own mapping to a site (Mappings, or the Websites tab of the service).
 *
 * `categoryId` is the column holding the category id in the outer query (service_categories.id or services.category_id).
 */
export function categoryShownOn(siteId: string, column: Column): SQL {
  const categoryId = qualified(column);
  return sql`(
    NOT EXISTS (SELECT 1 FROM ${m} cm WHERE cm.entity_type = 'SERVICE_CATEGORY' AND cm.entity_id = ${categoryId})
    OR EXISTS (SELECT 1 FROM ${m} cm WHERE cm.entity_type = 'SERVICE_CATEGORY' AND cm.entity_id = ${categoryId} AND cm.site_id = ${siteId})
  )`;
}

/** The ids of the sites this entity is mapped to, as a JSON array (for admin lists) */
export function mappedSiteIds(type: EntityType, column: Column) {
  const entityId = qualified(column);
  return sql<string[]>`coalesce(
    (SELECT json_agg(sm.site_id ORDER BY sm.site_id) FROM ${m} sm WHERE sm.entity_type = ${type} AND sm.entity_id = ${entityId}),
    '[]'::json
  )`;
}

/** The answer when content exists but this website may not show it */
export const notOnThisSite = (what: string) =>
  new AppError(403, 'NOT_ON_THIS_SITE', `${what} is not shown on this website`);

/**
 * Make this entity mapped to exactly these sites. A site that stays keeps its order and featured flag;
 * a new site gets it at the end of its list. Unknown site → 400 and nothing changes.
 * Returns the sites before and after, so the caller can refresh both.
 */
export async function setSites(type: EntityType, entityId: string, siteIds: string[]) {
  if (siteIds.length) {
    const known = await db.select({ id: sites.id }).from(sites).where(inArray(sites.id, siteIds));
    const have = new Set(known.map((s) => s.id));
    const missing = siteIds.filter((id) => !have.has(id));
    if (missing.length) throw badRequest('Some sites do not exist — nothing was saved', { missing });
  }
  const mine = and(eq(m.entityType, type), eq(m.entityId, entityId));
  return db.transaction(async (tx) => {
    const before = (await tx.select({ siteId: m.siteId }).from(m).where(mine)).map((r) => r.siteId);
    await tx.delete(m).where(siteIds.length ? and(mine, notInArray(m.siteId, siteIds)) : mine);
    const fresh = siteIds.filter((id) => !before.includes(id));
    for (const siteId of fresh) {
      const [last] = await tx
        .select({ v: max(m.displayOrder) })
        .from(m)
        .where(and(eq(m.siteId, siteId), eq(m.entityType, type)));
      await tx
        .insert(m)
        .values({ siteId, entityType: type, entityId, displayOrder: (last?.v ?? 0) + 1 })
        .onConflictDoNothing();
    }
    return { before, after: siteIds };
  });
}
