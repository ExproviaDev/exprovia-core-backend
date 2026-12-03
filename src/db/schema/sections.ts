import { pgTable, uuid, varchar, integer, boolean, jsonb, uniqueIndex } from 'drizzle-orm/pg-core';
import { createdAt, updatedAt } from './_shared';
import { sites } from './sites';

export const SECTION_TYPES = ['HOMEPAGE', 'NAVIGATION'] as const;
export type SectionType = (typeof SECTION_TYPES)[number];

export const siteSections = pgTable(
  'site_sections',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    siteId: uuid('site_id')
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    sectionType: varchar('section_type', { length: 30 }).$type<SectionType>().notNull(),
    sectionKey: varchar('section_key', { length: 100 }).notNull(), // hero, about, megaMenu …
    content: jsonb('content').$type<unknown>().notNull(),
    displayOrder: integer('display_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('uniq_site_section').on(t.siteId, t.sectionType, t.sectionKey)],
);

export type SiteSection = typeof siteSections.$inferSelect;
