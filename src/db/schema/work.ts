import { index, integer, pgTable, text, unique, uuid, varchar, boolean, date } from 'drizzle-orm/pg-core';
import { createdAt, updatedAt } from './_shared';
import { serviceStatus } from './_status';

const positioned = () => integer('position').notNull().default(0);

export const workCategories = pgTable('work_categories', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: varchar('slug', { length: 100 }).notNull().unique(),
  name: varchar('name', { length: 150 }).notNull(),
  position: positioned(),
  status: serviceStatus('status').notNull().default('draft'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const workItems = pgTable(
  'work_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: varchar('slug', { length: 160 }).notNull().unique(),
    client: varchar('client', { length: 255 }).notNull(),
    sector: varchar('sector', { length: 255 }).notNull(),
    tone: varchar('tone', { length: 1 }).notNull().default('p'),
    headline: varchar('headline', { length: 255 }).notNull(),
    summary: text('summary').notNull(),
    visualKind: varchar('visual_kind', { length: 20 }).notNull().default('image'),
    visualSrc: text('visual_src'),
    visualAlt: text('visual_alt'),
    mockup: varchar('mockup', { length: 50 }),
    overlayTitle: varchar('overlay_title', { length: 255 }).notNull(),
    overlayText: text('overlay_text').notNull(),
    featured: boolean('featured').notNull().default(false),
    hasPage: boolean('has_page').notNull().default(true),
    storyLabel: varchar('story_label', { length: 150 }),
    storyHref: text('story_href'),
    sortOrder: integer('sort_order').notNull().default(0),
    status: serviceStatus('status').notNull().default('draft'),
    pagePublished: boolean('page_published').notNull().default(false),
    updatedOn: date('updated_at_date'),
    seoTitle: varchar('seo_title', { length: 255 }),
    seoDescription: text('seo_description'),
    heroEyebrow: varchar('hero_eyebrow', { length: 255 }),
    heroIntro: text('hero_intro'),
    heroCoverSrc: text('hero_cover_src'),
    heroCoverAlt: text('hero_cover_alt'),
    liveUrl: text('live_url'),
    resultsNote: text('results_note'),
    challenge: text('challenge'),
    solution: text('solution'),
    outcome: text('outcome'),
    testimonialQuote: text('testimonial_quote'),
    testimonialName: varchar('testimonial_name', { length: 255 }),
    testimonialRole: varchar('testimonial_role', { length: 255 }),
    testimonialAvatarSrc: text('testimonial_avatar_src'),
    testimonialAvatarAlt: text('testimonial_avatar_alt'),
    ctaLabel: varchar('cta_label', { length: 255 }),
    ctaHref: text('cta_href'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('idx_work_items_order').on(t.sortOrder), index('idx_work_items_status').on(t.status)],
);

export const workItemCategories = pgTable(
  'work_item_categories',
  {
    workId: uuid('work_id')
      .notNull()
      .references(() => workItems.id, { onDelete: 'cascade' }),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => workCategories.id, { onDelete: 'restrict' }),
    position: positioned(),
  },
  (t) => [
    unique('uniq_work_item_category').on(t.workId, t.categoryId),
    index('idx_work_category_order').on(t.workId, t.position),
  ],
);

export const workTags = pgTable(
  'work_tags',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workId: uuid('work_id')
      .notNull()
      .references(() => workItems.id, { onDelete: 'cascade' }),
    value: varchar('value', { length: 80 }).notNull(),
    position: positioned(),
  },
  (t) => [index('idx_work_tags_order').on(t.workId, t.position)],
);

export const workResults = pgTable(
  'work_results',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workId: uuid('work_id')
      .notNull()
      .references(() => workItems.id, { onDelete: 'cascade' }),
    value: varchar('value', { length: 80 }).notNull(),
    label: varchar('label', { length: 255 }).notNull(),
    detail: text('detail'),
    position: positioned(),
  },
  (t) => [index('idx_work_results_order').on(t.workId, t.position)],
);

export const workStackItems = pgTable(
  'work_stack_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workId: uuid('work_id')
      .notNull()
      .references(() => workItems.id, { onDelete: 'cascade' }),
    value: varchar('value', { length: 100 }).notNull(),
    position: positioned(),
  },
  (t) => [index('idx_work_stack_order').on(t.workId, t.position)],
);

export const workFacts = pgTable(
  'work_facts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workId: uuid('work_id')
      .notNull()
      .references(() => workItems.id, { onDelete: 'cascade' }),
    label: varchar('label', { length: 120 }).notNull(),
    value: varchar('value', { length: 255 }).notNull(),
    position: positioned(),
  },
  (t) => [index('idx_work_facts_order').on(t.workId, t.position)],
);

export const workServices = pgTable(
  'work_services',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workId: uuid('work_id')
      .notNull()
      .references(() => workItems.id, { onDelete: 'cascade' }),
    value: varchar('value', { length: 120 }).notNull(),
    position: positioned(),
  },
  (t) => [index('idx_work_services_order').on(t.workId, t.position)],
);

export const workSections = pgTable(
  'work_sections',
  {
    workId: uuid('work_id')
      .notNull()
      .references(() => workItems.id, { onDelete: 'cascade' }),
    sectionKey: varchar('section_key', { length: 30 }).notNull(),
    eyebrow: varchar('eyebrow', { length: 255 }),
    heading: varchar('heading', { length: 255 }),
    intro: text('intro'),
  },
  (t) => [unique('uniq_work_section').on(t.workId, t.sectionKey)],
);

export const workHighlights = pgTable(
  'work_highlights',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workId: uuid('work_id')
      .notNull()
      .references(() => workItems.id, { onDelete: 'cascade' }),
    icon: varchar('icon', { length: 50 }).notNull(),
    title: varchar('title', { length: 255 }).notNull(),
    description: text('description').notNull(),
    position: positioned(),
  },
  (t) => [index('idx_work_highlights_order').on(t.workId, t.position)],
);

export const workGalleryItems = pgTable(
  'work_gallery_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workId: uuid('work_id')
      .notNull()
      .references(() => workItems.id, { onDelete: 'cascade' }),
    src: text('src').notNull(),
    alt: text('alt').notNull(),
    caption: text('caption'),
    position: positioned(),
  },
  (t) => [index('idx_work_gallery_order').on(t.workId, t.position)],
);

export const workProcessSteps = pgTable(
  'work_process_steps',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workId: uuid('work_id')
      .notNull()
      .references(() => workItems.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 255 }).notNull(),
    description: text('description').notNull(),
    duration: varchar('duration', { length: 100 }),
    position: positioned(),
  },
  (t) => [index('idx_work_process_order').on(t.workId, t.position)],
);

export const workTechGroups = pgTable(
  'work_tech_groups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workId: uuid('work_id')
      .notNull()
      .references(() => workItems.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 120 }).notNull(),
    position: positioned(),
  },
  (t) => [index('idx_work_tech_groups_order').on(t.workId, t.position)],
);

export const workTechItems = pgTable(
  'work_tech_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    groupId: uuid('group_id')
      .notNull()
      .references(() => workTechGroups.id, { onDelete: 'cascade' }),
    value: varchar('value', { length: 120 }).notNull(),
    position: positioned(),
  },
  (t) => [index('idx_work_tech_items_order').on(t.groupId, t.position)],
);

export const workRelated = pgTable(
  'work_related',
  {
    workId: uuid('work_id')
      .notNull()
      .references(() => workItems.id, { onDelete: 'cascade' }),
    relatedWorkId: uuid('related_work_id')
      .notNull()
      .references(() => workItems.id, { onDelete: 'cascade' }),
    position: positioned(),
  },
  (t) => [
    unique('uniq_work_related').on(t.workId, t.relatedWorkId),
    index('idx_work_related_order').on(t.workId, t.position),
  ],
);

export type WorkItem = typeof workItems.$inferSelect;
