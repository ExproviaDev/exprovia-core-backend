import { pgTable, uuid, varchar, integer, boolean, index, uniqueIndex } from 'drizzle-orm/pg-core';
import { createdAt } from './_shared';
import { sites } from './sites';

// SERVICE_CATEGORY: a main service shown on this site; SOLUTION_GROUP / SOLUTION: the same for solutions.
// A row = shown there (see siteAccess.service.ts). varchar column: a new type needs no migration.
export const ENTITY_TYPES = [
  'SERVICE',
  'LOCATION',
  'CASE_STUDY',
  'SERVICE_CATEGORY',
  'SOLUTION_GROUP',
  'SOLUTION',
  'INSIGHT',
  'WORK',
  'REVIEW',
] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

export const contentSiteMappings = pgTable(
  'content_site_mappings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    siteId: uuid('site_id')
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    entityType: varchar('entity_type', { length: 50 }).$type<EntityType>().notNull(),
    entityId: uuid('entity_id').notNull(),
    displayOrder: integer('display_order').notNull().default(0),
    isFeatured: boolean('is_featured').notNull().default(false),
    // INSIGHT only: one of the (at most INSIGHT_HOME_LIMIT) articles on this site's home page, in displayOrder
    isOnHome: boolean('is_on_home').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    // (site, type, entity) unique — attach/upsert আর public detail JOIN এটাই ব্যবহার করে।
    // Guideline-এর idx_site_entity হুবহু একই column — duplicate index লেখা ধীর করে, তাই বাদ দিয়েছি।
    uniqueIndex('uniq_site_entity_mapping').on(t.siteId, t.entityType, t.entityId),
    // public list: WHERE site_id=? AND entity_type=? ORDER BY display_order → sort ছাড়াই index থেকে আসে
    index('idx_site_type_order').on(t.siteId, t.entityType, t.displayOrder),
    // Revalidation.collect(): কোন কোন site-এ এই entity mapped
    index('idx_entity_lookup').on(t.entityType, t.entityId),
  ],
);

export type ContentSiteMapping = typeof contentSiteMappings.$inferSelect;
