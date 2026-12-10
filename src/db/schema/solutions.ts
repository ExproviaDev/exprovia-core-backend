import { relations, sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { createdAt, updatedAt } from './_shared';
import { serviceStatus } from './_status';
import { services } from './services';

// Solutions, built like services: plain columns, text[] lists and child tables, never jsonb.
// The public API joins them back into the frontend's solutionPage.schema.ts shape
// (exprovia-web-frontend). Which website shows what: content_site_mappings, SOLUTION_GROUP
// and SOLUTION rows (see siteAccess.service.ts). See solution-tables-spec.md.

// ───────── Enums ─────────

export const SOLUTION_TONES = ['p', 's', 't'] as const;
export const SOLUTION_SECTION_KEYS = ['challenges', 'capabilities', 'process', 'results', 'faqs'] as const;
export const SOLUTION_STAT_BLOCKS = ['hero', 'results'] as const;

export type SolutionTone = (typeof SOLUTION_TONES)[number];
/** The website's three tones as colours (the same as the main services' colours) */
export const TONE_HEX: Record<SolutionTone, string> = { p: '#5B3DF5', s: '#E85F2A', t: '#0B8F6E' };
export type SolutionSectionKey = (typeof SOLUTION_SECTION_KEYS)[number];
export type SolutionStatBlock = (typeof SOLUTION_STAT_BLOCKS)[number];

export const solutionSectionKey = pgEnum('solution_section_key', SOLUTION_SECTION_KEYS);
export const solutionStatBlock = pgEnum('solution_stat_block', SOLUTION_STAT_BLOCKS);

const textList = (name: string) =>
  text(name)
    .array()
    .notNull()
    .default(sql`'{}'::text[]`);
const position = () => integer('position').notNull();
const solutionRef = () =>
  uuid('solution_id')
    .notNull()
    .references(() => solutions.id, { onDelete: 'cascade' });

// ───────── Groups (main solutions: a mega menu column and a /solutions section) ─────────

export const solutionGroups = pgTable(
  'solution_groups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: varchar('slug', { length: 100 }).notNull().unique(), // → id
    anchor: varchar('anchor', { length: 100 }).unique(), // /solutions#<anchor>; null = slug
    label: varchar('label', { length: 100 }).notNull(), // "By industry"
    title: varchar('title', { length: 255 }).notNull(),
    intro: text('intro').notNull(),
    icon: varchar('icon', { length: 64 }), // Lucide name from react-icons/lu, e.g. LuFactory
    iconUrl: text('icon_url'), // old Cloudinary SVG: the website uses it only while icon is null
    color: varchar('color', { length: 7 }), // #RRGGBB; null = by position
    statLabel: varchar('stat_label', { length: 100 }), // "industries"
    badge: varchar('badge', { length: 100 }), // "Industry solution"
    position: position(), // admin order; each website has its own (display_order)
    status: serviceStatus('status').notNull().default('draft'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('idx_solution_groups_position').on(t.position)],
);

// ───────── Solutions (one page each) ─────────

export const solutions = pgTable(
  'solutions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: varchar('slug', { length: 255 }).notNull().unique(), // /solutions/:slug
    groupId: uuid('group_id')
      .notNull()
      .references(() => solutionGroups.id, { onDelete: 'restrict' }),
    groupPosition: integer('group_position').notNull().default(0),
    name: varchar('name', { length: 255 }).notNull(),
    summary: text('summary').notNull(),
    icon: varchar('icon', { length: 64 }), // Lucide name
    iconUrl: text('icon_url'), // old Cloudinary SVG, used only while icon is null
    imageUrl: text('image_url'), // https picture for its home page card; null = the website's own
    color: varchar('color', { length: 7 }), // #RRGGBB; null = by position
    status: serviceStatus('status').notNull().default('draft'),
    publishedAt: timestamp('published_at', { withTimezone: true }),

    seoTitle: varchar('seo_title', { length: 255 }),
    seoDescription: varchar('seo_description', { length: 320 }),

    heroEyebrow: varchar('hero_eyebrow', { length: 255 }),
    heroHeading: varchar('hero_heading', { length: 255 }).notNull(),
    heroIntro: text('hero_intro').notNull(),
    heroHighlights: textList('hero_highlights'),

    useDefaultProcess: boolean('use_default_process').notNull().default(true),
    resultsNote: text('results_note'),

    ctaHeading: varchar('cta_heading', { length: 255 }).notNull(),
    ctaText: text('cta_text').notNull(),
    ctaLabel: varchar('cta_label', { length: 100 }),
    ctaHref: varchar('cta_href', { length: 500 }),
    ctaHighlights: textList('cta_highlights'),

    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('idx_solutions_group_position').on(t.groupId, t.groupPosition),
    index('idx_solutions_status').on(t.status),
    check('chk_solutions_cta', sql`(${t.ctaLabel} IS NULL) = (${t.ctaHref} IS NULL)`),
  ],
);

// ───────── Section headings (override; no row or null = the website's default) ─────────

export const solutionSections = pgTable(
  'solution_sections',
  {
    solutionId: solutionRef(),
    sectionKey: solutionSectionKey('section_key').notNull(),
    eyebrow: varchar('eyebrow', { length: 100 }),
    heading: varchar('heading', { length: 255 }),
    intro: text('intro'),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.solutionId, t.sectionKey] })],
);

// ───────── List tables (position = order in the list, from 0) ─────────

const listCols = () => ({
  id: uuid('id').primaryKey().defaultRandom(),
  solutionId: solutionRef(),
  position: position(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const solutionStats = pgTable(
  'solution_stats',
  {
    ...listCols(),
    block: solutionStatBlock('block').notNull(), // hero → hero.stats, results → results.items
    value: varchar('value', { length: 50 }).notNull(),
    label: varchar('label', { length: 255 }).notNull(),
  },
  (t) => [index('idx_solution_stats_order').on(t.solutionId, t.block, t.position)],
);

export const solutionChallenges = pgTable(
  'solution_challenges',
  {
    ...listCols(),
    title: varchar('title', { length: 255 }).notNull(),
    description: text('description').notNull(),
  },
  (t) => [index('idx_solution_challenges_order').on(t.solutionId, t.position)],
);

export const solutionCapabilities = pgTable(
  'solution_capabilities',
  {
    ...listCols(),
    icon: varchar('icon', { length: 64 }), // Lucide name
    iconUrl: text('icon_url'), // old Cloudinary SVG, used only while icon is null
    title: varchar('title', { length: 255 }).notNull(),
    description: text('description').notNull(),
  },
  (t) => [index('idx_solution_capabilities_order').on(t.solutionId, t.position)],
);

export const solutionProcessSteps = pgTable(
  'solution_process_steps',
  {
    ...listCols(),
    title: varchar('title', { length: 255 }).notNull(),
    description: text('description').notNull(),
    duration: varchar('duration', { length: 50 }),
  },
  (t) => [index('idx_solution_process_steps_order').on(t.solutionId, t.position)],
);

export const solutionFaqs = pgTable(
  'solution_faqs',
  {
    ...listCols(),
    question: varchar('question', { length: 500 }).notNull(),
    answer: text('answer').notNull(),
  },
  (t) => [index('idx_solution_faqs_order').on(t.solutionId, t.position)],
);

// ───────── The default process (one row, used by every page with use_default_process) ─────────

export const solutionDefaultProcess = pgTable(
  'solution_default_process',
  {
    id: smallint('id').primaryKey().default(1),
    eyebrow: varchar('eyebrow', { length: 100 }),
    heading: varchar('heading', { length: 255 }),
    intro: text('intro'),
    updatedAt: updatedAt(),
  },
  (t) => [check('chk_solution_default_process_single', sql`${t.id} = 1`)],
);

export const solutionDefaultProcessSteps = pgTable(
  'solution_default_process_steps',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    position: position(),
    title: varchar('title', { length: 255 }).notNull(),
    description: text('description').notNull(),
    duration: varchar('duration', { length: 50 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('idx_solution_default_process_steps_order').on(t.position)],
);

// ───────── Joins ─────────

export const solutionServices = pgTable(
  'solution_services',
  {
    solutionId: solutionRef(),
    serviceId: uuid('service_id')
      .notNull()
      .references(() => services.id, { onDelete: 'cascade' }),
    position: position(),
  },
  (t) => [
    primaryKey({ columns: [t.solutionId, t.serviceId] }),
    index('idx_solution_services_service').on(t.serviceId),
  ],
);

export const solutionRelated = pgTable(
  'solution_related',
  {
    solutionId: solutionRef(),
    relatedId: uuid('related_id')
      .notNull()
      .references(() => solutions.id, { onDelete: 'cascade' }),
    position: position(),
  },
  (t) => [
    primaryKey({ columns: [t.solutionId, t.relatedId] }),
    index('idx_solution_related_related').on(t.relatedId),
    check('chk_solution_related_not_self', sql`${t.solutionId} <> ${t.relatedId}`),
  ],
);

// ───────── Relations (db.query.solutions.findFirst({ with: … }) = one SQL query) ─────────

export const solutionGroupsRelations = relations(solutionGroups, ({ many }) => ({
  solutions: many(solutions),
}));

export const solutionsRelations = relations(solutions, ({ one, many }) => ({
  group: one(solutionGroups, { fields: [solutions.groupId], references: [solutionGroups.id] }),
  sections: many(solutionSections),
  stats: many(solutionStats),
  challenges: many(solutionChallenges),
  capabilities: many(solutionCapabilities),
  processSteps: many(solutionProcessSteps),
  faqs: many(solutionFaqs),
  services: many(solutionServices),
  related: many(solutionRelated, { relationName: 'solution_related_from' }),
  relatedBy: many(solutionRelated, { relationName: 'solution_related_to' }),
}));

export const solutionSectionsRelations = relations(solutionSections, ({ one }) => ({
  solution: one(solutions, { fields: [solutionSections.solutionId], references: [solutions.id] }),
}));
export const solutionStatsRelations = relations(solutionStats, ({ one }) => ({
  solution: one(solutions, { fields: [solutionStats.solutionId], references: [solutions.id] }),
}));
export const solutionChallengesRelations = relations(solutionChallenges, ({ one }) => ({
  solution: one(solutions, { fields: [solutionChallenges.solutionId], references: [solutions.id] }),
}));
export const solutionCapabilitiesRelations = relations(solutionCapabilities, ({ one }) => ({
  solution: one(solutions, { fields: [solutionCapabilities.solutionId], references: [solutions.id] }),
}));
export const solutionProcessStepsRelations = relations(solutionProcessSteps, ({ one }) => ({
  solution: one(solutions, { fields: [solutionProcessSteps.solutionId], references: [solutions.id] }),
}));
export const solutionFaqsRelations = relations(solutionFaqs, ({ one }) => ({
  solution: one(solutions, { fields: [solutionFaqs.solutionId], references: [solutions.id] }),
}));
export const solutionServicesRelations = relations(solutionServices, ({ one }) => ({
  solution: one(solutions, { fields: [solutionServices.solutionId], references: [solutions.id] }),
  service: one(services, { fields: [solutionServices.serviceId], references: [services.id] }),
}));
export const solutionRelatedRelations = relations(solutionRelated, ({ one }) => ({
  solution: one(solutions, {
    fields: [solutionRelated.solutionId],
    references: [solutions.id],
    relationName: 'solution_related_from',
  }),
  related: one(solutions, {
    fields: [solutionRelated.relatedId],
    references: [solutions.id],
    relationName: 'solution_related_to',
  }),
}));
