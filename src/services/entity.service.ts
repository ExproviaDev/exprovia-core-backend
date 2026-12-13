import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../config/db';
import {
  caseStudies,
  contentSiteMappings,
  locationPages,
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

export async function entityExists(type: EntityType, id: string): Promise<boolean> {
  switch (type) {
    case 'SERVICE':
      return (
        (await db.select({ id: services.id }).from(services).where(eq(services.id, id)).limit(1)).length > 0
      );
    case 'LOCATION':
      return (
        (
          await db
            .select({ id: locationPages.id })
            .from(locationPages)
            .where(eq(locationPages.id, id))
            .limit(1)
        ).length > 0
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
