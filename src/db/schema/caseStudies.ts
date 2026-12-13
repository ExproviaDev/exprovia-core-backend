import { relations, sql, type SQL } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { createdAt, updatedAt } from './_shared';
import { serviceStatus } from './_status';
import { workItems } from './work';

/*
 * A case study page, all in typed columns and child tables: no jsonb, no JSON in text, no HTML.
 * Case study → phases → sections → blocks → items (an item's children point to it by parent_id).
 * The website's contract: exprovia-web-frontend src/schemas/caseStudyPage.schema.ts
 */

export const CASE_STUDY_BLOCK_TYPES = [
  'facts',
  'table',
  'workflow',
  'comparison',
  'timeline',
  'paragraph',
  'riskMatrix',
  'decisions',
  'architecture',
  'disclosure',
  'chatWireframe',
  'chatDemo',
  'adminPreview',
  'video',
  'metrics',
  'distribution',
  'cta',
] as const;
export const CASE_STUDY_ITEM_KINDS = [
  'fact',
  'row',
  'milestone',
  'risk',
  'decision',
  'node',
  'branches',
  'branch',
  'side',
  'workflow',
  'scenario',
  'note',
  'panel',
  'panel_item',
  'segment',
] as const;
export const CASE_STUDY_LEVELS = ['Low', 'Medium', 'High', 'Critical'] as const;

export const caseStudyBlockType = pgEnum('case_study_block_type', CASE_STUDY_BLOCK_TYPES);
export const caseStudyItemKind = pgEnum('case_study_item_kind', CASE_STUDY_ITEM_KINDS);
export const caseStudyLevel = pgEnum('case_study_level', CASE_STUDY_LEVELS);
export const caseStudyFactsLayout = pgEnum('case_study_facts_layout', ['list', 'cards']);
export const caseStudySide = pgEnum('case_study_side', ['before', 'after']);

/** A Postgres text[] (an array, not jsonb) */
const textList = (name: string) =>
  text(name)
    .array()
    .notNull()
    .default(sql`'{}'::text[]`);

/** Filled in, not only spaces */
const filled = (c: SQL | AnyPgColumn) => sql`btrim(coalesce(${c}, '')) <> ''`;

export const caseStudies = pgTable(
  'case_studies',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: varchar('slug', { length: 255 }).notNull().unique(),
    client: varchar('client', { length: 255 }).notNull(),
    headline: varchar('headline', { length: 255 }).notNull(), // the card title
    summary: text('summary').notNull(), // also the meta description
    demo: boolean('demo').notNull().default(false),
    // the project (Work item) this case study is about: its page links here, and this page links there
    workId: uuid('work_id').references(() => workItems.id, { onDelete: 'set null' }),
    coverUrl: text('cover_url'), // needed before publishing
    coverAlt: varchar('cover_alt', { length: 255 }),
    heroHeadline: varchar('hero_headline', { length: 255 }), // the page's H1, needed before publishing
    heroEyebrow: varchar('hero_eyebrow', { length: 150 }),
    coverCaption: varchar('cover_caption', { length: 255 }),
    showcaseTitle: varchar('showcase_title', { length: 255 }), // null: no showcase band
    showcaseEyebrow: varchar('showcase_eyebrow', { length: 150 }),
    showcaseIntro: text('showcase_intro'),
    status: serviceStatus('status').notNull().default('draft'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('idx_case_studies_updated').on(t.updatedAt),
    index('idx_case_studies_status').on(t.status),
    index('idx_case_studies_work').on(t.workId), // the Work page finds its case studies
    index('idx_case_studies_headline_trgm').using('gin', t.headline.op('gin_trgm_ops')),
  ],
);

const caseStudyId = () =>
  uuid('case_study_id')
    .notNull()
    .references(() => caseStudies.id, { onDelete: 'cascade' });

export const caseStudyMetrics = pgTable(
  'case_study_metrics',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    caseStudyId: caseStudyId(),
    position: integer('position').notNull(),
    value: varchar('value', { length: 40 }).notNull(),
    label: varchar('label', { length: 120 }).notNull(),
    detail: varchar('detail', { length: 255 }),
  },
  (t) => [index('idx_case_study_metrics_order').on(t.caseStudyId, t.position)],
);

export const caseStudyHeroFacts = pgTable(
  'case_study_hero_facts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    caseStudyId: caseStudyId(),
    position: integer('position').notNull(),
    label: varchar('label', { length: 80 }).notNull(),
    value: varchar('value', { length: 150 }).notNull(),
  },
  (t) => [index('idx_case_study_hero_facts_order').on(t.caseStudyId, t.position)],
);

export const caseStudySlides = pgTable(
  'case_study_slides',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    caseStudyId: caseStudyId(),
    position: integer('position').notNull(),
    src: text('src').notNull(),
    alt: varchar('alt', { length: 255 }).notNull(),
    title: varchar('title', { length: 120 }).notNull(),
    caption: text('caption'),
  },
  (t) => [index('idx_case_study_slides_order').on(t.caseStudyId, t.position)],
);

export const caseStudyPhases = pgTable(
  'case_study_phases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    caseStudyId: caseStudyId(),
    position: integer('position').notNull(),
    title: varchar('title', { length: 150 }).notNull(),
    summary: varchar('summary', { length: 255 }),
  },
  (t) => [index('idx_case_study_phases_order').on(t.caseStudyId, t.position)],
);

export const caseStudySections = pgTable(
  'case_study_sections',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    phaseId: uuid('phase_id')
      .notNull()
      .references(() => caseStudyPhases.id, { onDelete: 'cascade' }),
    caseStudyId: caseStudyId(), // for the unique anchor and the one demo section
    position: integer('position').notNull(), // inside its phase
    anchor: varchar('anchor', { length: 80 }).notNull(), // the API's section id
    navLabel: varchar('nav_label', { length: 80 }).notNull(),
    title: varchar('title', { length: 255 }).notNull(),
    intro: text('intro'),
    aliases: textList('aliases'),
    isDemoTarget: boolean('is_demo_target').notNull().default(false), // hero.demoSectionId
  },
  (t) => [
    index('idx_case_study_sections_order').on(t.phaseId, t.position),
    uniqueIndex('uq_case_study_sections_anchor').on(t.caseStudyId, t.anchor),
    uniqueIndex('uq_case_study_sections_demo')
      .on(t.caseStudyId)
      .where(sql`${t.isDemoTarget}`),
    check('chk_case_study_sections_anchor', sql`${t.anchor} ~ '^[a-z][a-z0-9-]*$'`),
  ],
);

export const caseStudyBlocks = pgTable(
  'case_study_blocks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sectionId: uuid('section_id')
      .notNull()
      .references(() => caseStudySections.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    type: caseStudyBlockType('type').notNull(),
    text: text('text'), // paragraph, disclosure
    caption: varchar('caption', { length: 255 }), // table, architecture, chatWireframe, adminPreview, video, distribution; riskMatrix: matrixCaption
    caption2: varchar('caption_2', { length: 255 }), // riskMatrix: registerCaption
    label: varchar('label', { length: 255 }), // workflow, video
    title: varchar('title', { length: 255 }), // chatDemo
    summary: varchar('summary', { length: 255 }), // disclosure
    layout: caseStudyFactsLayout('layout'), // facts
    steps: textList('steps'), // workflow
    columns: textList('columns'), // table
    badgeColumns: textList('badge_columns'), // table
    assistantName: varchar('assistant_name', { length: 100 }), // chatWireframe, chatDemo
    assistantStatus: varchar('assistant_status', { length: 100 }), // chatWireframe
    greeting: text('greeting'), // chatWireframe
    shortcuts: textList('shortcuts'), // chatWireframe
    placeholder: varchar('placeholder', { length: 150 }), // chatWireframe
    badge: varchar('badge', { length: 60 }), // chatDemo
    src: text('src'), // video
    poster: text('poster'), // video
    description: text('description'), // video
  },
  (t) => [
    index('idx_case_study_blocks_order').on(t.sectionId, t.position),
    // each type needs its own fields; "at least one item" is checked by zod (items are another table)
    check(
      'chk_case_study_block_content',
      sql`CASE ${t.type}
        WHEN 'paragraph' THEN ${filled(t.text)}
        WHEN 'table' THEN ${filled(t.caption)} AND cardinality(${t.columns}) >= 2
        WHEN 'workflow' THEN ${filled(t.label)} AND cardinality(${t.steps}) >= 1
        WHEN 'disclosure' THEN ${filled(t.summary)}
        WHEN 'chatWireframe' THEN ${filled(t.assistantName)} AND ${filled(t.greeting)}
        WHEN 'chatDemo' THEN ${filled(t.title)} AND ${filled(t.assistantName)}
        WHEN 'adminPreview' THEN ${filled(t.caption)}
        WHEN 'distribution' THEN ${filled(t.caption)}
        WHEN 'video' THEN ${filled(t.src)} AND ${filled(t.poster)} AND ${filled(t.label)}
        ELSE true
      END`,
    ),
  ],
);

export const caseStudyBlockItems = pgTable(
  'case_study_block_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    blockId: uuid('block_id')
      .notNull()
      .references(() => caseStudyBlocks.id, { onDelete: 'cascade' }),
    parentId: uuid('parent_id').references((): AnyPgColumn => caseStudyBlockItems.id, {
      onDelete: 'cascade',
    }), // branch → branches, panel_item → panel
    position: integer('position').notNull(), // inside the same parent
    kind: caseStudyItemKind('kind').notNull(),
    label: varchar('label', { length: 255 }), // fact, side, workflow, scenario (name), panel_item, segment
    title: varchar('title', { length: 255 }), // milestone, risk (name), decision, node, branch, scenario, note, panel
    detail: text('detail'), // fact, milestone, node, branch, note
    whenLabel: varchar('when_label', { length: 60 }), // milestone
    status: varchar('status', { length: 120 }), // panel_item
    amount: numeric('amount', { precision: 14, scale: 2, mode: 'number' }), // segment (value)
    side: caseStudySide('side'), // side
    steps: textList('steps'), // side, workflow, scenario, branch
    tags: textList('tags'), // node
    cells: textList('cells'), // row
    likelihood: caseStudyLevel('likelihood'), // risk
    impact: caseStudyLevel('impact'), // risk
    severity: caseStudyLevel('severity'), // risk
    mitigation: text('mitigation'), // risk
    recovery: text('recovery'), // risk
    problem: text('problem'), // decision
    options: text('options'), // decision
    approach: text('approach'), // decision
    rationale: text('rationale'), // decision
    tradeoffs: text('tradeoffs'), // decision
    question: text('question'), // scenario
    answer: text('answer'), // scenario
    source: text('source'), // scenario
  },
  (t) => [
    index('idx_case_study_block_items_order').on(t.blockId, t.parentId, t.position),
    check(
      'chk_case_study_item_content',
      sql`CASE ${t.kind}
        WHEN 'fact' THEN ${filled(t.label)} AND ${filled(t.detail)}
        WHEN 'row' THEN cardinality(${t.cells}) >= 2
        WHEN 'milestone' THEN ${filled(t.title)} AND ${filled(t.detail)}
        WHEN 'risk' THEN ${filled(t.title)} AND ${t.likelihood} IS NOT NULL AND ${t.likelihood} <> 'Critical'
          AND ${t.impact} IS NOT NULL AND ${t.severity} IS NOT NULL
          AND ${filled(t.mitigation)} AND ${filled(t.recovery)}
        WHEN 'decision' THEN ${filled(t.title)} AND ${filled(t.problem)} AND ${filled(t.options)}
          AND ${filled(t.approach)} AND ${filled(t.rationale)} AND ${filled(t.tradeoffs)}
        WHEN 'node' THEN ${filled(t.title)}
        WHEN 'branch' THEN ${filled(t.title)}
        WHEN 'side' THEN ${t.side} IS NOT NULL AND ${filled(t.label)} AND cardinality(${t.steps}) >= 1
        WHEN 'workflow' THEN ${filled(t.label)} AND cardinality(${t.steps}) >= 1
        WHEN 'scenario' THEN ${filled(t.label)} AND ${filled(t.title)} AND ${filled(t.question)}
          AND ${filled(t.answer)} AND ${filled(t.source)} AND cardinality(${t.steps}) >= 1
        WHEN 'note' THEN ${filled(t.title)} AND ${filled(t.detail)}
        WHEN 'panel' THEN ${filled(t.title)}
        WHEN 'panel_item' THEN ${filled(t.label)} AND ${filled(t.status)}
        WHEN 'segment' THEN ${filled(t.label)} AND ${t.amount} > 0
        ELSE true
      END`,
    ),
    // only a branch and a panel item sit inside another item, and they always do
    check(
      'chk_case_study_item_parent',
      sql`(${t.parentId} IS NOT NULL) = (${t.kind} IN ('branch', 'panel_item'))`,
    ),
  ],
);

// ───────── Relations ─────────

export const caseStudiesRelations = relations(caseStudies, ({ many }) => ({
  metrics: many(caseStudyMetrics),
  heroFacts: many(caseStudyHeroFacts),
  slides: many(caseStudySlides),
  phases: many(caseStudyPhases),
  sections: many(caseStudySections),
}));
export const caseStudyMetricsRelations = relations(caseStudyMetrics, ({ one }) => ({
  caseStudy: one(caseStudies, { fields: [caseStudyMetrics.caseStudyId], references: [caseStudies.id] }),
}));
export const caseStudyHeroFactsRelations = relations(caseStudyHeroFacts, ({ one }) => ({
  caseStudy: one(caseStudies, { fields: [caseStudyHeroFacts.caseStudyId], references: [caseStudies.id] }),
}));
export const caseStudySlidesRelations = relations(caseStudySlides, ({ one }) => ({
  caseStudy: one(caseStudies, { fields: [caseStudySlides.caseStudyId], references: [caseStudies.id] }),
}));
export const caseStudyPhasesRelations = relations(caseStudyPhases, ({ one, many }) => ({
  caseStudy: one(caseStudies, { fields: [caseStudyPhases.caseStudyId], references: [caseStudies.id] }),
  sections: many(caseStudySections),
}));
export const caseStudySectionsRelations = relations(caseStudySections, ({ one, many }) => ({
  phase: one(caseStudyPhases, { fields: [caseStudySections.phaseId], references: [caseStudyPhases.id] }),
  caseStudy: one(caseStudies, { fields: [caseStudySections.caseStudyId], references: [caseStudies.id] }),
  blocks: many(caseStudyBlocks),
}));
export const caseStudyBlocksRelations = relations(caseStudyBlocks, ({ one, many }) => ({
  section: one(caseStudySections, {
    fields: [caseStudyBlocks.sectionId],
    references: [caseStudySections.id],
  }),
  items: many(caseStudyBlockItems),
}));
export const caseStudyBlockItemsRelations = relations(caseStudyBlockItems, ({ one }) => ({
  block: one(caseStudyBlocks, { fields: [caseStudyBlockItems.blockId], references: [caseStudyBlocks.id] }),
}));

export type CaseStudy = typeof caseStudies.$inferSelect;
export type CaseStudyBlockRow = typeof caseStudyBlocks.$inferSelect;
export type CaseStudyItemRow = typeof caseStudyBlockItems.$inferSelect;
export type NewCaseStudyBlockRow = typeof caseStudyBlocks.$inferInsert;
export type NewCaseStudyItemRow = typeof caseStudyBlockItems.$inferInsert;
