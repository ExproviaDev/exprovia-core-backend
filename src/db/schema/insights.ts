import { relations, sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { createdAt, updatedAt } from './_shared';
import { serviceStatus } from './_status';

export const INSIGHT_BLOCK_TYPES = [
  'heading',
  'paragraph',
  'list',
  'callout',
  'quote',
  'image',
  'table',
  'code',
] as const;
export const insightBlockType = pgEnum('insight_block_type', INSIGHT_BLOCK_TYPES);
const textList = (name: string) =>
  text(name)
    .array()
    .notNull()
    .default(sql`'{}'::text[]`);

export const insightCategories = pgTable(
  'insight_categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: varchar('slug', { length: 100 }).notNull().unique(),
    label: varchar('label', { length: 100 }).notNull(),
    tag: varchar('tag', { length: 100 }).notNull(),
    color: varchar('color', { length: 7 }), // #RRGGBB; null = purple
    position: integer('position').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('idx_insight_categories_position').on(t.position)],
);

export const insights = pgTable(
  'insights',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: varchar('slug', { length: 255 }).notNull().unique(),
    title: varchar('title', { length: 255 }).notNull(),
    excerpt: text('excerpt').notNull(),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => insightCategories.id, { onDelete: 'restrict' }),
    // no author: the website that shows the article is its author (its name on the byline)
    color: varchar('color', { length: 7 }), // #RRGGBB; null = its category's colour
    coverUrl: text('cover_url'),
    coverAlt: varchar('cover_alt', { length: 255 }),
    takeaways: textList('takeaways'),
    readMinutes: smallint('read_minutes'),
    seoTitle: varchar('seo_title', { length: 255 }),
    seoDescription: varchar('seo_description', { length: 320 }),
    focusKeyword: varchar('focus_keyword', { length: 150 }),
    keywords: textList('keywords'),
    ctaHeading: varchar('cta_heading', { length: 255 }),
    ctaText: text('cta_text'),
    ctaLabel: varchar('cta_label', { length: 100 }),
    ctaHref: varchar('cta_href', { length: 500 }),
    status: serviceStatus('status').notNull().default('draft'),
    publishedAt: date('published_at'),
    contentUpdatedAt: date('content_updated_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('idx_insights_status').on(t.status),
    index('idx_insights_category').on(t.categoryId),
    index('idx_insights_published').on(t.publishedAt.desc()),
    check('chk_insights_cta_link', sql`(${t.ctaLabel} IS NULL) = (${t.ctaHref} IS NULL)`),
  ],
);

export const insightBlocks = pgTable(
  'insight_blocks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    insightId: uuid('insight_id')
      .notNull()
      .references(() => insights.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    type: insightBlockType('type').notNull(),
    level: smallint('level'),
    anchor: varchar('anchor', { length: 120 }),
    title: varchar('title', { length: 255 }),
    text: text('text'),
    cite: varchar('cite', { length: 255 }),
    ordered: boolean('ordered'),
    items: textList('items'),
    imageUrl: text('image_url'),
    imageAlt: varchar('image_alt', { length: 255 }),
    caption: text('caption'),
    language: varchar('language', { length: 30 }),
    code: text('code'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('idx_insight_blocks_order').on(t.insightId, t.position),
    // each type needs its own fields (and non-blank text); a table's cells are in insight_table_rows
    check(
      'chk_insight_block_content',
      sql`CASE ${t.type}
        WHEN 'heading' THEN btrim(coalesce(${t.text}, '')) <> '' AND ${t.level} IN (2, 3)
        WHEN 'paragraph' THEN btrim(coalesce(${t.text}, '')) <> ''
        WHEN 'quote' THEN btrim(coalesce(${t.text}, '')) <> ''
        WHEN 'callout' THEN btrim(coalesce(${t.text}, '')) <> ''
        WHEN 'list' THEN cardinality(${t.items}) > 0
        WHEN 'image' THEN ${t.imageUrl} IS NOT NULL AND btrim(coalesce(${t.imageAlt}, '')) <> ''
        WHEN 'code' THEN btrim(coalesce(${t.code}, '')) <> ''
        ELSE true
      END`,
    ),
  ],
);

export const insightTableRows = pgTable(
  'insight_table_rows',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    blockId: uuid('block_id')
      .notNull()
      .references(() => insightBlocks.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    isHeader: boolean('is_header').notNull().default(false),
    cells: textList('cells'),
  },
  (t) => [
    index('idx_insight_table_rows_order').on(t.blockId, t.position),
    check('chk_insight_table_cells', sql`cardinality(${t.cells}) BETWEEN 2 AND 6`),
  ],
);

export const insightFaqs = pgTable(
  'insight_faqs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    insightId: uuid('insight_id')
      .notNull()
      .references(() => insights.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    question: varchar('question', { length: 500 }).notNull(),
    answer: text('answer').notNull(),
  },
  (t) => [index('idx_insight_faqs_order').on(t.insightId, t.position)],
);

export const insightRelated = pgTable(
  'insight_related',
  {
    insightId: uuid('insight_id')
      .notNull()
      .references(() => insights.id, { onDelete: 'cascade' }),
    relatedId: uuid('related_id')
      .notNull()
      .references(() => insights.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.insightId, t.relatedId] }),
    check('chk_insight_related_not_self', sql`${t.insightId} <> ${t.relatedId}`),
  ],
);

export const insightCategoriesRelations = relations(insightCategories, ({ many }) => ({
  insights: many(insights),
}));
export const insightsRelations = relations(insights, ({ one, many }) => ({
  category: one(insightCategories, { fields: [insights.categoryId], references: [insightCategories.id] }),
  blocks: many(insightBlocks),
  faqs: many(insightFaqs),
  related: many(insightRelated, { relationName: 'insight_related_from' }),
  relatedBy: many(insightRelated, { relationName: 'insight_related_to' }),
}));
export const insightBlocksRelations = relations(insightBlocks, ({ one, many }) => ({
  insight: one(insights, { fields: [insightBlocks.insightId], references: [insights.id] }),
  rows: many(insightTableRows),
}));
export const insightTableRowsRelations = relations(insightTableRows, ({ one }) => ({
  block: one(insightBlocks, { fields: [insightTableRows.blockId], references: [insightBlocks.id] }),
}));
export const insightFaqsRelations = relations(insightFaqs, ({ one }) => ({
  insight: one(insights, { fields: [insightFaqs.insightId], references: [insights.id] }),
}));
export const insightRelatedRelations = relations(insightRelated, ({ one }) => ({
  insight: one(insights, {
    fields: [insightRelated.insightId],
    references: [insights.id],
    relationName: 'insight_related_from',
  }),
  related: one(insights, {
    fields: [insightRelated.relatedId],
    references: [insights.id],
    relationName: 'insight_related_to',
  }),
}));

export type InsightCategory = typeof insightCategories.$inferSelect;
export type Insight = typeof insights.$inferSelect;
export type InsightBlock = typeof insightBlocks.$inferSelect;
