import { pgTable, uuid, varchar, text, jsonb, index } from 'drizzle-orm/pg-core';
import { createdAt, updatedAt, type SeoMetadata } from './_shared';

export const services = pgTable(
  'services',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: varchar('slug', { length: 255 }).notNull().unique(), // unique = public /services/:slug-এর index
    title: varchar('title', { length: 255 }).notNull(),
    shortDescription: text('short_description').notNull(),
    fullContentHtml: text('full_content_html').notNull(),
    iconName: varchar('icon_name', { length: 100 }),
    seoMetadata: jsonb('seo_metadata').$type<SeoMetadata>().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('idx_services_updated').on(t.updatedAt),                              // admin list default sort
    index('idx_services_title_trgm').using('gin', t.title.op('gin_trgm_ops')),  // ?q= search (ILIKE '%…%')
  ],
);

export type Service = typeof services.$inferSelect;
