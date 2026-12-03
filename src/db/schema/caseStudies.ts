import { pgTable, uuid, varchar, text, jsonb, index } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { createdAt, updatedAt, type SeoMetadata } from './_shared';

export type Metric = { label: string; value: string };

export const caseStudies = pgTable(
  'case_studies',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: varchar('slug', { length: 255 }).notNull().unique(),
    clientName: varchar('client_name', { length: 255 }).notNull(),
    title: varchar('title', { length: 255 }).notNull(),
    summary: text('summary').notNull(),
    fullContentHtml: text('full_content_html').notNull().default(''),
    coverImage: text('cover_image'),
    metrics: jsonb('metrics')
      .$type<Metric[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    seoMetadata: jsonb('seo_metadata').$type<SeoMetadata>(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('idx_case_studies_updated').on(t.updatedAt),
    index('idx_case_studies_title_trgm').using('gin', t.title.op('gin_trgm_ops')),
  ],
);

export type CaseStudy = typeof caseStudies.$inferSelect;
