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
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { createdAt, updatedAt } from './_shared';
import { SERVICE_STATUSES, serviceStatus, type ServiceStatus } from './_status';
import { caseStudies } from './caseStudies';
import { solutionServices } from './solutions';

export { SERVICE_STATUSES, serviceStatus, type ServiceStatus };

// A service page is built from plain columns and child tables, never jsonb, so the admin
// dashboard is only input fields. The public API joins it back into the frontend's
// servicePage.schema.ts shape (exprovia-web-frontend). See service-tables-spec.md.

// ───────── Enums ─────────

export const SECTION_KEYS = [
  'problems',
  'use_cases',
  'features',
  'architecture',
  'integrations',
  'process',
  'engagements',
  'trust',
  'faq',
] as const;
export const CARD_SECTIONS = ['use_cases', 'features', 'trust'] as const;
export const CHAT_SENDERS = ['user', 'bot'] as const;
export const EXTRA_SECTION_TYPES = ['cards', 'checklist', 'stats', 'comparison', 'text', 'cta'] as const;
export const EXTRA_SECTION_AFTER = [
  'hero',
  'problems',
  'useCases',
  'features',
  'architecture',
  'integrations',
  'process',
  'engagements',
  'trust',
  'faq',
] as const;
export const SECTION_BACKGROUNDS = ['plain', 'dotted', 'lavender', 'peach'] as const;
export const MEDIA_TYPES = ['image', 'video'] as const;

export type SectionKey = (typeof SECTION_KEYS)[number];
export type CardSection = (typeof CARD_SECTIONS)[number];

/** A Lucide icon name from react-icons/lu, e.g. 'LuShoppingCart' (checked against src/lib/lucideIcons.ts). */
const serviceIcon = (name: string) => varchar(name, { length: 64 });
export const serviceSectionKey = pgEnum('service_section_key', SECTION_KEYS);
export const serviceCardSection = pgEnum('service_card_section', CARD_SECTIONS);
export const chatSender = pgEnum('chat_sender', CHAT_SENDERS);
export const extraSectionType = pgEnum('extra_section_type', EXTRA_SECTION_TYPES);
export const extraSectionAfter = pgEnum('extra_section_after', EXTRA_SECTION_AFTER);
export const sectionBackground = pgEnum('section_background', SECTION_BACKGROUNDS);
export const serviceMediaType = pgEnum('service_media_type', MEDIA_TYPES);

const textList = (name: string) =>
  text(name)
    .array()
    .notNull()
    .default(sql`'{}'::text[]`);
const position = () => integer('position').notNull();
const serviceRef = () =>
  uuid('service_id')
    .notNull()
    .references(() => services.id, { onDelete: 'cascade' });

// ───────── Categories (the 6 main services) ─────────

/** At most this many main services can be featured on one website (the home page's service cards) */
export const SERVICE_CATEGORY_FEATURED_LIMIT = 6;

export const serviceCategories = pgTable(
  'service_categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: varchar('slug', { length: 100 }).notNull().unique(), // anchor: /services#<slug>
    name: varchar('name', { length: 255 }).notNull(),
    tagline: varchar('tagline', { length: 255 }).notNull(),
    description: text('description').notNull(), // block on /services
    cardDescription: text('card_description').notNull(), // home card (longer)
    tags: textList('tags'), // home card chips
    icon: serviceIcon('icon').notNull(),
    color: varchar('color', { length: 7 }).notNull(), // card and chip color, #rrggbb
    imageUrl: text('image_url'), // home card and block picture (https); null only for rows made before it
    // The category page's Overview: shown only with a title. Its lists are the tables below.
    overviewTitle: varchar('overview_title', { length: 255 }),
    overviewAccent: varchar('overview_accent', { length: 255 }), // words after the title, in the accent color
    position: position(),
    status: serviceStatus('status').notNull().default('draft'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('idx_service_categories_position').on(t.position)],
);

// ───────── A category page's Overview: one table per list, in position order ─────────

const categoryListCols = () => ({
  id: uuid('id').primaryKey().defaultRandom(),
  categoryId: uuid('category_id')
    .notNull()
    .references(() => serviceCategories.id, { onDelete: 'cascade' }),
  position: position(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Paragraphs under the title; the first is shown larger */
export const serviceCategoryIntro = pgTable(
  'service_category_intro',
  { ...categoryListCols(), text: text('text').notNull() },
  (t) => [index('idx_service_category_intro_order').on(t.categoryId, t.position)],
);

/** "Right for you if" points */
export const serviceCategoryFit = pgTable(
  'service_category_fit',
  { ...categoryListCols(), text: varchar('text', { length: 255 }).notNull() },
  (t) => [index('idx_service_category_fit_order').on(t.categoryId, t.position)],
);

/** Benefits: a title and a sentence each */
export const serviceCategoryBenefits = pgTable(
  'service_category_benefits',
  {
    ...categoryListCols(),
    title: varchar('title', { length: 150 }).notNull(),
    text: text('text').notNull(),
  },
  (t) => [index('idx_service_category_benefits_order').on(t.categoryId, t.position)],
);

/** "How a project runs": the steps, in order (the website calls them approach) */
export const serviceCategorySteps = pgTable(
  'service_category_steps',
  {
    ...categoryListCols(),
    title: varchar('title', { length: 150 }).notNull(),
    text: text('text').notNull(),
  },
  (t) => [index('idx_service_category_steps_order').on(t.categoryId, t.position)],
);

// ───────── Services (sub-services) ─────────

export const services = pgTable(
  'services',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: varchar('slug', { length: 255 }).notNull().unique(), // /services/:slug
    title: varchar('title', { length: 255 }).notNull(), // → name
    shortDescription: text('short_description').notNull(), // listing card text
    iconName: serviceIcon('icon_name'),
    status: serviceStatus('status').notNull().default('draft'),
    publishedAt: timestamp('published_at', { withTimezone: true }),

    // listing card inside its category block
    categoryId: uuid('category_id')
      .notNull()
      .references(() => serviceCategories.id, { onDelete: 'restrict' }),
    categoryPosition: integer('category_position').notNull().default(0),
    cardPoints: textList('card_points'),
    pagePublished: boolean('page_published').notNull().default(false), // the detail page exists

    // SEO → title, description
    metaTitle: varchar('meta_title', { length: 255 }).notNull(),
    metaDescription: varchar('meta_description', { length: 320 }).notNull(),
    ogImage: text('og_image'),
    keywords: textList('keywords'),

    // default call to action → cta
    ctaLabel: varchar('cta_label', { length: 100 }).notNull(),
    ctaHref: varchar('cta_href', { length: 500 }).notNull(),

    // hero
    heroEyebrow: varchar('hero_eyebrow', { length: 255 }),
    heroHeading: varchar('hero_heading', { length: 255 }).notNull(),
    heroIntro: text('hero_intro').notNull(),
    heroPrimaryLabel: varchar('hero_primary_label', { length: 100 }),
    heroPrimaryHref: varchar('hero_primary_href', { length: 500 }),
    heroSecondaryLabel: varchar('hero_secondary_label', { length: 100 }),
    heroSecondaryHref: varchar('hero_secondary_href', { length: 500 }),
    heroHighlights: textList('hero_highlights'),
    // the picture or video beside the hero copy; alt: what it shows, for screen readers and Google
    heroMediaType: serviceMediaType('hero_media_type'),
    heroMediaUrl: text('hero_media_url'),
    heroMediaAlt: varchar('hero_media_alt', { length: 255 }),
    heroMediaPoster: text('hero_media_poster'),

    // proof panel
    proofEnabled: boolean('proof_enabled').notNull().default(false),
    proofEyebrow: varchar('proof_eyebrow', { length: 255 }),
    proofHeading: varchar('proof_heading', { length: 255 }),
    proofDescription: text('proof_description'),
    proofPoints: textList('proof_points'),
    proofLinkLabel: varchar('proof_link_label', { length: 100 }),
    proofLinkHref: varchar('proof_link_href', { length: 500 }),
    // the case study the panel shows: its headline, summary, first 3 metrics and link fill what is empty
    proofCaseStudyId: uuid('proof_case_study_id').references(() => caseStudies.id, { onDelete: 'set null' }),

    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('idx_services_updated').on(t.updatedAt), // admin list default sort
    index('idx_services_title_trgm').using('gin', t.title.op('gin_trgm_ops')), // ?q= search
    index('idx_services_status').on(t.status),
    index('idx_services_category_position').on(t.categoryId, t.categoryPosition),
    index('idx_services_proof_case_study').on(t.proofCaseStudyId), // a case study change finds its services
    check('chk_services_hero_primary', sql`(${t.heroPrimaryLabel} IS NULL) = (${t.heroPrimaryHref} IS NULL)`),
    check(
      'chk_services_hero_secondary',
      sql`(${t.heroSecondaryLabel} IS NULL) = (${t.heroSecondaryHref} IS NULL)`,
    ),
    check('chk_services_hero_media', sql`(${t.heroMediaType} IS NULL) = (${t.heroMediaUrl} IS NULL)`),
  ],
);

// ───────── Section headings and on/off (one row per service and section) ─────────

export const serviceSections = pgTable(
  'service_sections',
  {
    serviceId: serviceRef(),
    sectionKey: serviceSectionKey('section_key').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    eyebrow: varchar('eyebrow', { length: 255 }),
    heading: varchar('heading', { length: 255 }),
    intro: text('intro'),
    navLabel: varchar('nav_label', { length: 100 }),
    note: text('note'), // architecture, integrations, engagements
    labelBefore: varchar('label_before', { length: 100 }), // problems
    labelAfter: varchar('label_after', { length: 100 }),
    customHeading: varchar('custom_heading', { length: 255 }), // integrations "Don't see your tool?"
    customDescription: text('custom_description'),
    customLinkLabel: varchar('custom_link_label', { length: 100 }),
    customLinkHref: varchar('custom_link_href', { length: 500 }),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.serviceId, t.sectionKey] })],
);

// ───────── List tables (position = order in the list, from 0) ─────────

const listCols = () => ({
  id: uuid('id').primaryKey().defaultRandom(),
  serviceId: serviceRef(),
  position: position(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const serviceFacts = pgTable(
  'service_facts',
  {
    ...listCols(),
    value: varchar('value', { length: 50 }).notNull(),
    label: varchar('label', { length: 255 }).notNull(),
  },
  (t) => [index('idx_service_facts_order').on(t.serviceId, t.position)],
);

export const serviceProblems = pgTable(
  'service_problems',
  {
    ...listCols(),
    beforeText: text('before_text').notNull(),
    afterText: text('after_text').notNull(),
  },
  (t) => [index('idx_service_problems_order').on(t.serviceId, t.position)],
);

export const serviceCards = pgTable(
  'service_cards',
  {
    ...listCols(),
    section: serviceCardSection('section').notNull(),
    icon: serviceIcon('icon').notNull(),
    title: varchar('title', { length: 255 }).notNull(),
    description: text('description').notNull(),
    examples: textList('examples'), // use_cases only
  },
  (t) => [index('idx_service_cards_order').on(t.serviceId, t.section, t.position)],
);

export const serviceStages = pgTable(
  'service_stages',
  {
    ...listCols(),
    label: varchar('label', { length: 100 }).notNull(),
    title: varchar('title', { length: 255 }).notNull(),
    items: textList('items'),
  },
  (t) => [index('idx_service_stages_order').on(t.serviceId, t.position)],
);

export const serviceIntegrationGroups = pgTable(
  'service_integration_groups',
  {
    ...listCols(),
    title: varchar('title', { length: 255 }).notNull(),
    icon: serviceIcon('icon').notNull(),
    description: text('description'),
  },
  (t) => [index('idx_service_integration_groups_order').on(t.serviceId, t.position)],
);

export const serviceIntegrations = pgTable(
  'service_integrations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    groupId: uuid('group_id')
      .notNull()
      .references(() => serviceIntegrationGroups.id, { onDelete: 'cascade' }),
    position: position(),
    name: varchar('name', { length: 100 }).notNull(),
    logo: varchar('logo', { length: 100 }), // file name in the site's public/icons, without .svg
    icon: serviceIcon('icon'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('idx_service_integrations_order').on(t.groupId, t.position)],
);

export const serviceProcessSteps = pgTable(
  'service_process_steps',
  {
    ...listCols(),
    title: varchar('title', { length: 255 }).notNull(),
    icon: serviceIcon('icon').notNull(),
    timing: varchar('timing', { length: 50 }).notNull(), // "Week 1–2"
    weekStart: smallint('week_start'),
    weekEnd: smallint('week_end'),
    description: text('description').notNull(),
    deliverables: textList('deliverables'),
  },
  (t) => [
    index('idx_service_process_steps_order').on(t.serviceId, t.position),
    check('chk_process_weeks_pair', sql`(${t.weekStart} IS NULL) = (${t.weekEnd} IS NULL)`),
    check('chk_process_weeks_order', sql`${t.weekStart} IS NULL OR ${t.weekStart} <= ${t.weekEnd}`),
  ],
);

export const servicePlans = pgTable(
  'service_plans',
  {
    ...listCols(),
    name: varchar('name', { length: 255 }).notNull(),
    badge: varchar('badge', { length: 50 }),
    price: varchar('price', { length: 100 }).notNull(), // "From $1,500"
    timing: varchar('timing', { length: 100 }),
    description: text('description'),
    includes: textList('includes'),
    ctaLabel: varchar('cta_label', { length: 100 }),
    ctaHref: varchar('cta_href', { length: 500 }),
    featured: boolean('featured').notNull().default(false),
  },
  (t) => [
    index('idx_service_plans_order').on(t.serviceId, t.position),
    // at most one featured plan per service
    uniqueIndex('uniq_service_plans_featured')
      .on(t.serviceId)
      .where(sql`${t.featured}`),
    check('chk_service_plans_cta', sql`(${t.ctaLabel} IS NULL) = (${t.ctaHref} IS NULL)`),
  ],
);

export const serviceFaqs = pgTable(
  'service_faqs',
  {
    ...listCols(),
    question: varchar('question', { length: 500 }).notNull(),
    answer: text('answer').notNull(),
  },
  (t) => [index('idx_service_faqs_order').on(t.serviceId, t.position)],
);

export const serviceChatScenarios = pgTable(
  'service_chat_scenarios',
  {
    ...listCols(),
    code: varchar('code', { length: 50 }).notNull(), // → id
    label: varchar('label', { length: 100 }).notNull(),
    outcome: text('outcome').notNull(),
  },
  (t) => [
    index('idx_service_chat_scenarios_order').on(t.serviceId, t.position),
    unique('uniq_service_chat_scenarios_code').on(t.serviceId, t.code),
  ],
);

export const serviceChatMessages = pgTable(
  'service_chat_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    scenarioId: uuid('scenario_id')
      .notNull()
      .references(() => serviceChatScenarios.id, { onDelete: 'cascade' }),
    position: position(),
    sender: chatSender('sender').notNull(), // → from
    text: text('text').notNull(),
    chips: textList('chips'),
    // card: { label, title, meta } — all three or none
    cardLabel: varchar('card_label', { length: 100 }),
    cardTitle: varchar('card_title', { length: 255 }),
    cardMeta: varchar('card_meta', { length: 255 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('idx_service_chat_messages_order').on(t.scenarioId, t.position),
    check(
      'chk_chat_card_all_or_none',
      sql`(${t.cardLabel} IS NULL) = (${t.cardTitle} IS NULL) AND (${t.cardTitle} IS NULL) = (${t.cardMeta} IS NULL)`,
    ),
  ],
);

export const serviceExtraSections = pgTable(
  'service_extra_sections',
  {
    ...listCols(),
    anchorId: varchar('anchor_id', { length: 100 }).notNull(), // → id
    type: extraSectionType('type').notNull(),
    afterSection: extraSectionAfter('after_section').notNull().default('trust'),
    background: sectionBackground('background').notNull().default('plain'),
    eyebrow: varchar('eyebrow', { length: 255 }),
    heading: varchar('heading', { length: 255 }).notNull(),
    intro: text('intro'),
    navLabel: varchar('nav_label', { length: 100 }),
    labelBefore: varchar('label_before', { length: 100 }), // comparison
    labelAfter: varchar('label_after', { length: 100 }),
    linkLabel: varchar('link_label', { length: 100 }), // cta
    linkHref: varchar('link_href', { length: 500 }),
  },
  (t) => [
    index('idx_service_extra_sections_order').on(t.serviceId, t.position),
    unique('uniq_service_extra_sections_anchor').on(t.serviceId, t.anchorId),
  ],
);

export const serviceExtraItems = pgTable(
  'service_extra_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    extraSectionId: uuid('extra_section_id')
      .notNull()
      .references(() => serviceExtraSections.id, { onDelete: 'cascade' }),
    position: position(),
    icon: serviceIcon('icon'), // cards
    title: varchar('title', { length: 255 }), // cards
    description: text('description'), // cards
    tags: textList('tags'), // cards
    value: varchar('value', { length: 50 }), // stats
    label: varchar('label', { length: 255 }), // stats
    beforeText: text('before_text'), // comparison
    afterText: text('after_text'), // comparison
    text: text('text'), // checklist, text, cta
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('idx_service_extra_items_order').on(t.extraSectionId, t.position)],
);

// ───────── Relations (db.query.services.findFirst({ with: … }) = one SQL query) ─────────

export const serviceCategoriesRelations = relations(serviceCategories, ({ many }) => ({
  services: many(services),
  intro: many(serviceCategoryIntro),
  fit: many(serviceCategoryFit),
  benefits: many(serviceCategoryBenefits),
  steps: many(serviceCategorySteps),
}));
export const serviceCategoryIntroRelations = relations(serviceCategoryIntro, ({ one }) => ({
  category: one(serviceCategories, {
    fields: [serviceCategoryIntro.categoryId],
    references: [serviceCategories.id],
  }),
}));
export const serviceCategoryFitRelations = relations(serviceCategoryFit, ({ one }) => ({
  category: one(serviceCategories, {
    fields: [serviceCategoryFit.categoryId],
    references: [serviceCategories.id],
  }),
}));
export const serviceCategoryBenefitsRelations = relations(serviceCategoryBenefits, ({ one }) => ({
  category: one(serviceCategories, {
    fields: [serviceCategoryBenefits.categoryId],
    references: [serviceCategories.id],
  }),
}));
export const serviceCategoryStepsRelations = relations(serviceCategorySteps, ({ one }) => ({
  category: one(serviceCategories, {
    fields: [serviceCategorySteps.categoryId],
    references: [serviceCategories.id],
  }),
}));

export const servicesRelations = relations(services, ({ one, many }) => ({
  category: one(serviceCategories, { fields: [services.categoryId], references: [serviceCategories.id] }),
  sections: many(serviceSections),
  facts: many(serviceFacts),
  problems: many(serviceProblems),
  cards: many(serviceCards),
  stages: many(serviceStages),
  integrationGroups: many(serviceIntegrationGroups),
  processSteps: many(serviceProcessSteps),
  plans: many(servicePlans),
  faqs: many(serviceFaqs),
  chatScenarios: many(serviceChatScenarios),
  extraSections: many(serviceExtraSections),
  proofCaseStudy: one(caseStudies, { fields: [services.proofCaseStudyId], references: [caseStudies.id] }),
  solutions: many(solutionServices), // solutions that list this service (no column here)
}));

export const serviceSectionsRelations = relations(serviceSections, ({ one }) => ({
  service: one(services, { fields: [serviceSections.serviceId], references: [services.id] }),
}));
export const serviceFactsRelations = relations(serviceFacts, ({ one }) => ({
  service: one(services, { fields: [serviceFacts.serviceId], references: [services.id] }),
}));
export const serviceProblemsRelations = relations(serviceProblems, ({ one }) => ({
  service: one(services, { fields: [serviceProblems.serviceId], references: [services.id] }),
}));
export const serviceCardsRelations = relations(serviceCards, ({ one }) => ({
  service: one(services, { fields: [serviceCards.serviceId], references: [services.id] }),
}));
export const serviceStagesRelations = relations(serviceStages, ({ one }) => ({
  service: one(services, { fields: [serviceStages.serviceId], references: [services.id] }),
}));
export const serviceIntegrationGroupsRelations = relations(serviceIntegrationGroups, ({ one, many }) => ({
  service: one(services, { fields: [serviceIntegrationGroups.serviceId], references: [services.id] }),
  items: many(serviceIntegrations),
}));
export const serviceIntegrationsRelations = relations(serviceIntegrations, ({ one }) => ({
  group: one(serviceIntegrationGroups, {
    fields: [serviceIntegrations.groupId],
    references: [serviceIntegrationGroups.id],
  }),
}));
export const serviceProcessStepsRelations = relations(serviceProcessSteps, ({ one }) => ({
  service: one(services, { fields: [serviceProcessSteps.serviceId], references: [services.id] }),
}));
export const servicePlansRelations = relations(servicePlans, ({ one }) => ({
  service: one(services, { fields: [servicePlans.serviceId], references: [services.id] }),
}));
export const serviceFaqsRelations = relations(serviceFaqs, ({ one }) => ({
  service: one(services, { fields: [serviceFaqs.serviceId], references: [services.id] }),
}));
export const serviceChatScenariosRelations = relations(serviceChatScenarios, ({ one, many }) => ({
  service: one(services, { fields: [serviceChatScenarios.serviceId], references: [services.id] }),
  messages: many(serviceChatMessages),
}));
export const serviceChatMessagesRelations = relations(serviceChatMessages, ({ one }) => ({
  scenario: one(serviceChatScenarios, {
    fields: [serviceChatMessages.scenarioId],
    references: [serviceChatScenarios.id],
  }),
}));
export const serviceExtraSectionsRelations = relations(serviceExtraSections, ({ one, many }) => ({
  service: one(services, { fields: [serviceExtraSections.serviceId], references: [services.id] }),
  items: many(serviceExtraItems),
}));
export const serviceExtraItemsRelations = relations(serviceExtraItems, ({ one }) => ({
  extraSection: one(serviceExtraSections, {
    fields: [serviceExtraItems.extraSectionId],
    references: [serviceExtraSections.id],
  }),
}));

export type ServiceCategory = typeof serviceCategories.$inferSelect;
export type Service = typeof services.$inferSelect;
