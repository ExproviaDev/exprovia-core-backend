import { and, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import { db } from '../config/db';
import {
  caseStudies,
  contentSiteMappings,
  serviceCategories,
  services,
  solutionGroups,
  solutions,
  insights,
  workItems,
  reviews,
  type EntityType,
} from '../db/schema';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Each content type's table, with its id and status (draft / published / archived) */
export function entityTable(type: EntityType): { table: PgTable; id: PgColumn; status: PgColumn } {
  const t =
    type === 'SERVICE'
      ? services
      : type === 'SERVICE_CATEGORY'
        ? serviceCategories
        : type === 'SOLUTION_GROUP'
          ? solutionGroups
          : type === 'SOLUTION'
            ? solutions
            : type === 'INSIGHT'
              ? insights
              : type === 'WORK'
                ? workItems
                : type === 'REVIEW'
                  ? reviews
                  : caseStudies;
  return { table: t, id: t.id, status: t.status };
}

/** Its status, or null when there is no such content */
export async function entityStatus(type: EntityType, id: string): Promise<string | null> {
  const t = entityTable(type);
  const [row] = await db.select({ status: t.status }).from(t.table).where(eq(t.id, id)).limit(1);
  return (row?.status as string | undefined) ?? null;
}

/** SQL: the content of this mapping row is live (published). For counting the places it holds. */
export function mappingIsLive(type: EntityType): SQL {
  const t = entityTable(type);
  return sql`exists (select 1 from ${t.table} where ${t.id} = ${contentSiteMappings.entityId} and ${t.status} = 'published')`;
}

/**
 * Content that goes offline (draft or archived) gives up its places on every website: Featured (the
 * home page cards, Most requested, the Editor's pick …) and On the home page. A draft would hold a place
 * and show nowhere, and the admin would have to find it to free the place. Call it in the same
 * transaction as the status change.
 */
export async function unfeature(tx: Tx | typeof db, type: EntityType, ids: string | string[]) {
  const list = Array.isArray(ids) ? ids : [ids];
  if (!list.length) return;
  await tx
    .update(contentSiteMappings)
    .set({ isFeatured: false, isOnHome: false })
    .where(
      and(
        eq(contentSiteMappings.entityType, type),
        inArray(contentSiteMappings.entityId, list),
        or(eq(contentSiteMappings.isFeatured, true), eq(contentSiteMappings.isOnHome, true)),
      ),
    );
}

export async function entityExists(type: EntityType, id: string): Promise<boolean> {
  switch (type) {
    case 'SERVICE':
      return (
        (await db.select({ id: services.id }).from(services).where(eq(services.id, id)).limit(1)).length > 0
      );
    case 'SERVICE_CATEGORY':
      return (
        (
          await db
            .select({ id: serviceCategories.id })
            .from(serviceCategories)
            .where(eq(serviceCategories.id, id))
            .limit(1)
        ).length > 0
      );
    case 'CASE_STUDY':
      return (
        (await db.select({ id: caseStudies.id }).from(caseStudies).where(eq(caseStudies.id, id)).limit(1))
          .length > 0
      );
    case 'SOLUTION_GROUP':
      return (
        (
          await db
            .select({ id: solutionGroups.id })
            .from(solutionGroups)
            .where(eq(solutionGroups.id, id))
            .limit(1)
        ).length > 0
      );
    case 'SOLUTION':
      return (
        (await db.select({ id: solutions.id }).from(solutions).where(eq(solutions.id, id)).limit(1)).length >
        0
      );
    case 'INSIGHT':
      return (
        (await db.select({ id: insights.id }).from(insights).where(eq(insights.id, id)).limit(1)).length > 0
      );
    case 'WORK':
      return (
        (await db.select({ id: workItems.id }).from(workItems).where(eq(workItems.id, id)).limit(1)).length >
        0
      );
    case 'REVIEW':
      return (
        (await db.select({ id: reviews.id }).from(reviews).where(eq(reviews.id, id)).limit(1)).length > 0
      );
  }
}

/** content_site_mappings.entity_id-এ FK নেই (৩টা টেবিলকে point করে), তাই content delete-এর সাথে একই transaction-এ মুছি */
export async function deleteMappings(tx: Tx, type: EntityType, ids: string[]) {
  if (!ids.length) return;
  await tx
    .delete(contentSiteMappings)
    .where(and(eq(contentSiteMappings.entityType, type), inArray(contentSiteMappings.entityId, ids)));
}
