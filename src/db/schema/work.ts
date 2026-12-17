import { boolean, index, integer, pgEnum, pgTable, text, unique, uuid, varchar } from 'drizzle-orm/pg-core';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { createdAt, updatedAt } from './_shared';
import { serviceStatus } from './_status';
import { caseStudies } from './caseStudies';

const positioned = () => integer('position').notNull().default(0);

/**
 * Project sizes, smallest first (One Page … Enterprise): a list the admin keeps in the catalog.
 * The hero's meter has one step per size, in this order; a project picks one (from) or a range (from … to).
 */
/** The home page shows the featured projects: at most this many on one website (Mappings → Work) */
export const WORK_FEATURED_LIMIT = 4;

export const workSizes = pgTable('work_sizes', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: varchar('slug', { length: 100 }).notNull().unique(),
  name: varchar('name', { length: 150 }).notNull(),
  position: positioned(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** A technology's role on one project: a platform it runs on, or a tool it is built with */
export const WORK_TECH_ROLES = ['platform', 'built_with'] as const;
export const workTechRole = pgEnum('work_tech_role', WORK_TECH_ROLES);

export const workCategories = pgTable('work_categories', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: varchar('slug', { length: 100 }).notNull().unique(),
  name: varchar('name', { length: 150 }).notNull(),
  position: positioned(),
  status: serviceStatus('status').notNull().default('draft'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * The FAQ section of a project page, as a new project starts: the admin can change every word.
 * The intro names the project, so it is written when the project is made (faqIntroFor).
 */
export const WORK_FAQ_DEFAULTS = {
  faqEyebrow: 'Project FAQ',
  faqTitle: 'Questions about',
  faqTitleAccent: 'this project',
  faqCtaTitle: 'Still have questions?',
  faqCtaText: "Can't find your answer? Ask me directly.",
  faqCtaButtonLabel: 'Ask me anything',
  faqCtaButtonHref: '#contact',
  faqCtaLinkLabel: 'View all FAQs',
  faqCtaLinkHref: '/faq',
};
export const faqIntroFor = (title: string) => `Quick answers on how ${title} was built and what it includes.`;
const faq = WORK_FAQ_DEFAULTS;

/** The "Plugins & integrations" section's heading as a new project starts. Its coloured line is the
 * project's name, written when the project is made. */
export const WORK_PLUGINS_DEFAULTS = {
  pluginsEyebrow: 'Plugins & integrations',
  pluginsTitle: 'What each tool does on',
  pluginsIntro:
    'Every tool on the site, in the order a visitor meets them: from the pages they see to what keeps the site measured, fast and safe.',
};
const plugins = WORK_PLUGINS_DEFAULTS;

/** The hero (top of the page) as a new project starts: the buttons and the labels of the facts grid */
export const WORK_HERO_DEFAULTS = {
  heroCaseStudyLabel: 'View Case Study',
  heroLiveLabel: 'Visit Live Site',
  heroIndustriesLabel: 'Industries',
  heroBuiltForLabel: 'Built for',
  heroPlatformsLabel: 'Platforms',
  heroThemeLabel: 'Theme',
  heroSizeLabel: 'Project size',
  heroBuiltWithLabel: 'Built with',
  heroSeeAllLabel: 'See all',
  heroFeaturesLabel: 'Features',
};
const hero = WORK_HERO_DEFAULTS;

/** The "Project overview" section as a new project starts. Its text names the project (overviewTextFor). */
export const WORK_OVERVIEW_DEFAULTS = {
  overviewEyebrow: 'Project overview',
  overviewTitle: 'What I did on',
  overviewTitleAccent: 'this project',
  overviewCaseStudyLabel: 'Read the full case study',
  overviewScopeLabel: 'Project scope',
  overviewScopeLinkLabel: 'See how it came together',
};
const overview = WORK_OVERVIEW_DEFAULTS;
export const overviewTextFor = (title: string) =>
  `On ${title}, I took the project from the first call to launch: the plan, the design, the build and the handover.`;

/** The "Project workflow" section as a new project starts: its heading, then the steps (WORK_WORKFLOW_STEPS) */
export const WORK_WORKFLOW_DEFAULTS = {
  workflowEyebrow: 'Project workflow',
  workflowTitle: 'From the first call',
  workflowTitleAccent: 'to launch',
};
const workflow = WORK_WORKFLOW_DEFAULTS;
export const workflowIntroFor = (title: string) =>
  `How ${title} came together, step by step: every stage from the first conversation to the handover.`;

/** The steps a new project starts with, in order: the admin changes every word */
export const WORK_WORKFLOW_STEPS = [
  {
    icon: 'LuMessageCircle',
    title: 'Enquiry & discovery',
    description:
      'The project started with a conversation about the business: its audience and what the website had to achieve.',
  },
  {
    icon: 'LuFlag',
    title: 'Requirements',
    description: 'Turned the goals into a clear list of requirements.',
  },
  {
    icon: 'LuFileText',
    title: 'Proposal & plan',
    description: 'Agreed the scope, timeline and milestones, so every stage had a clear goal and deadline.',
  },
  {
    icon: 'LuLayoutGrid',
    title: 'Sitemap & wireframes',
    description:
      'Mapped the sitemap, page structure and user journeys, and sketched wireframes for the key pages.',
  },
  {
    icon: 'LuPanelsTopLeft',
    title: 'UI/UX design',
    description:
      'Designed the layouts and visual style for every key page, with versions for desktop, tablet and mobile.',
  },
  { icon: 'LuCode', title: 'Development', description: 'Built the site on the chosen platform and stack.' },
  { icon: 'LuSparkles', title: 'Features', description: 'Implemented the features the site needed.' },
  { icon: 'LuBlocks', title: 'Integrations', description: 'Set up the plugins and integrations.' },
  {
    icon: 'LuSearch',
    title: 'Content & SEO',
    description:
      'Added the content and images, and set up page titles, meta descriptions and clean URLs for search engines.',
  },
  {
    icon: 'LuCheck',
    title: 'Testing & QA',
    description:
      'Tested pages, forms and features across browsers and devices, and tuned loading speed before launch.',
  },
  {
    icon: 'LuRocket',
    title: 'Launch',
    description: 'Took the site live, with the domain, hosting and final checks in place.',
  },
  {
    icon: 'LuUser',
    title: 'Handover & support',
    description:
      'Handed the site over with guidance for the team, and stayed available for support after launch.',
  },
] as const;

/** The tech stack section's heading as a new project starts. Its intro names the project (stackIntroFor). */
export const WORK_STACK_DEFAULTS = {
  stackEyebrow: 'Tech stack',
  stackTitle: 'What it is built with,',
  stackTitleAccent: 'and why',
};
const stack = WORK_STACK_DEFAULTS;
export const stackIntroFor = (title: string) =>
  `Every layer behind ${title}, from the foundation up: what each one does and why it was the right fit over the usual alternatives.`;

export const workItems = pgTable(
  'work_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: varchar('slug', { length: 160 }).notNull().unique(),
    title: varchar('title', { length: 255 }).notNull(), // the project's name
    tagline: varchar('tagline', { length: 255 }), // the line under the name
    summary: text('summary'), // a sentence or two for search results; the website writes one when empty
    liveUrl: text('live_url'),
    // a full-page screenshot: the website shows the top, middle and bottom of it
    screenshotSrc: text('screenshot_src'),
    screenshotAlt: text('screenshot_alt'),
    theme: varchar('theme', { length: 120 }),
    // the size meter: one size, or a range from … to (catalog sizes; a size in use cannot be deleted)
    sizeFromId: uuid('size_from_id').references(() => workSizes.id, { onDelete: 'restrict' }),
    sizeToId: uuid('size_to_id').references(() => workSizes.id, { onDelete: 'restrict' }),
    // the hero: the line under the tagline (empty: written from the stack), its buttons, the facts grid's labels
    heroText: text('hero_text'),
    heroCaseStudyLabel: varchar('hero_case_study_label', { length: 80 })
      .notNull()
      .default(hero.heroCaseStudyLabel),
    heroLiveLabel: varchar('hero_live_label', { length: 80 }).notNull().default(hero.heroLiveLabel),
    heroIndustriesLabel: varchar('hero_industries_label', { length: 80 })
      .notNull()
      .default(hero.heroIndustriesLabel),
    heroBuiltForLabel: varchar('hero_built_for_label', { length: 80 })
      .notNull()
      .default(hero.heroBuiltForLabel),
    heroPlatformsLabel: varchar('hero_platforms_label', { length: 80 })
      .notNull()
      .default(hero.heroPlatformsLabel),
    // the line under the platforms (empty: the first platform's "What it is")
    heroPlatformNote: text('hero_platform_note'),
    heroThemeLabel: varchar('hero_theme_label', { length: 80 }).notNull().default(hero.heroThemeLabel),
    heroSizeLabel: varchar('hero_size_label', { length: 80 }).notNull().default(hero.heroSizeLabel),
    heroBuiltWithLabel: varchar('hero_built_with_label', { length: 80 })
      .notNull()
      .default(hero.heroBuiltWithLabel),
    heroSeeAllLabel: varchar('hero_see_all_label', { length: 80 }).notNull().default(hero.heroSeeAllLabel),
    heroFeaturesLabel: varchar('hero_features_label', { length: 80 })
      .notNull()
      .default(hero.heroFeaturesLabel),
    // the "Project overview" section: heading, text, the case study button, and the scope card's labels
    overviewEyebrow: varchar('overview_eyebrow', { length: 80 }).notNull().default(overview.overviewEyebrow),
    overviewTitle: varchar('overview_title', { length: 160 }).notNull().default(overview.overviewTitle),
    overviewTitleAccent: varchar('overview_title_accent', { length: 160 }).default(
      overview.overviewTitleAccent,
    ),
    overviewText: text('overview_text').notNull().default(''),
    // the button links to this case study (shown only where it is live)
    overviewCaseStudyId: uuid('overview_case_study_id').references((): AnyPgColumn => caseStudies.id, {
      onDelete: 'set null',
    }),
    overviewCaseStudyLabel: varchar('overview_case_study_label', { length: 80 })
      .notNull()
      .default(overview.overviewCaseStudyLabel),
    overviewScopeLabel: varchar('overview_scope_label', { length: 80 })
      .notNull()
      .default(overview.overviewScopeLabel),
    overviewScopeLinkLabel: varchar('overview_scope_link_label', { length: 80 })
      .notNull()
      .default(overview.overviewScopeLinkLabel),
    // the "Project workflow" section's heading; its steps are in work_workflow_steps
    workflowEyebrow: varchar('workflow_eyebrow', { length: 80 }).notNull().default(workflow.workflowEyebrow),
    workflowTitle: varchar('workflow_title', { length: 160 }).notNull().default(workflow.workflowTitle),
    workflowTitleAccent: varchar('workflow_title_accent', { length: 160 }).default(
      workflow.workflowTitleAccent,
    ),
    workflowIntro: text('workflow_intro').notNull().default(''),
    // the tech stack section's heading; each technology's text is on the project (work_item_technologies)
    stackEyebrow: varchar('stack_eyebrow', { length: 80 }).notNull().default(stack.stackEyebrow),
    stackTitle: varchar('stack_title', { length: 160 }).notNull().default(stack.stackTitle),
    stackTitleAccent: varchar('stack_title_accent', { length: 160 }).default(stack.stackTitleAccent),
    stackIntro: text('stack_intro').notNull().default(''),
    // the "Plugins & integrations" section's heading; its stages and plugins come from the catalog
    pluginsEyebrow: varchar('plugins_eyebrow', { length: 80 }).notNull().default(plugins.pluginsEyebrow),
    pluginsTitle: varchar('plugins_title', { length: 160 }).notNull().default(plugins.pluginsTitle),
    pluginsTitleAccent: varchar('plugins_title_accent', { length: 160 }),
    pluginsIntro: text('plugins_intro').notNull().default(plugins.pluginsIntro),
    // the FAQ section, top to bottom: label, heading, intro, then the "Still have questions?" card
    faqEyebrow: varchar('faq_eyebrow', { length: 80 }).notNull().default(faq.faqEyebrow),
    faqTitle: varchar('faq_title', { length: 160 }).notNull().default(faq.faqTitle),
    faqTitleAccent: varchar('faq_title_accent', { length: 160 }).default(faq.faqTitleAccent),
    faqIntro: text('faq_intro').notNull().default(''),
    faqCtaAvatarSrc: text('faq_cta_avatar_src'),
    faqCtaAvatarAlt: varchar('faq_cta_avatar_alt', { length: 255 }),
    faqCtaTitle: varchar('faq_cta_title', { length: 160 }).notNull().default(faq.faqCtaTitle),
    faqCtaText: text('faq_cta_text').notNull().default(faq.faqCtaText),
    faqCtaButtonLabel: varchar('faq_cta_button_label', { length: 80 })
      .notNull()
      .default(faq.faqCtaButtonLabel),
    faqCtaButtonHref: text('faq_cta_button_href').notNull().default(faq.faqCtaButtonHref),
    faqCtaLinkLabel: varchar('faq_cta_link_label', { length: 80 }).notNull().default(faq.faqCtaLinkLabel),
    faqCtaLinkHref: text('faq_cta_link_href').default(faq.faqCtaLinkHref), // empty: no second link
    sortOrder: integer('sort_order').notNull().default(0),
    // like a service: status = published puts the card live; pagePublished opens /work/<slug> too
    status: serviceStatus('status').notNull().default('draft'),
    pagePublished: boolean('page_published').notNull().default(false),
    seoTitle: varchar('seo_title', { length: 255 }),
    seoDescription: text('seo_description'),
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

// ── Catalog: written once, shared by every project ──────────────────────────────────────────

/** A platform or tool (AWS, Next.js, React …): the same summary and reasons on every project */
export const workTechnologies = pgTable('work_technologies', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: varchar('slug', { length: 100 }).notNull().unique(),
  name: varchar('name', { length: 150 }).notNull(),
  logoSrc: text('logo_src'),
  layer: varchar('layer', { length: 120 }), // Platform, JavaScript library, CSS framework …
  summary: text('summary'),
  whyUsed: text('why_used'),
  compareNote: text('compare_note'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** "Compared with": the usual alternatives to one technology, in order */
export const workTechnologyAlternatives = pgTable(
  'work_technology_alternatives',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    technologyId: uuid('technology_id')
      .notNull()
      .references(() => workTechnologies.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 120 }).notNull(),
    position: positioned(),
  },
  (t) => [index('idx_work_tech_alt_order').on(t.technologyId, t.position)],
);

/**
 * A stage plugins are grouped in (Capture enquiries → Forms & lead capture …), in visitor order.
 * A project copies one when it adds a card (work_item_integration_groups), then writes its own.
 */
export const workIntegrationGroups = pgTable('work_integration_groups', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: varchar('slug', { length: 100 }).notNull().unique(),
  stage: varchar('stage', { length: 120 }),
  name: varchar('name', { length: 150 }).notNull(),
  description: text('description'),
  icon: varchar('icon', { length: 50 }),
  position: positioned(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** A plugin or integration (AWIN, CookieYes …) and what it does */
export const workIntegrations = pgTable(
  'work_integrations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: varchar('slug', { length: 100 }).notNull().unique(),
    name: varchar('name', { length: 150 }).notNull(),
    logoSrc: text('logo_src'),
    note: text('note'),
    // null = "More tools", after every group
    groupId: uuid('group_id').references(() => workIntegrationGroups.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('idx_work_integrations_group').on(t.groupId)],
);

// ── One project's picks from the catalog ─────────────────────────────────────────────────────

export const workItemTechnologies = pgTable(
  'work_item_technologies',
  {
    workId: uuid('work_id')
      .notNull()
      .references(() => workItems.id, { onDelete: 'cascade' }),
    technologyId: uuid('technology_id')
      .notNull()
      .references(() => workTechnologies.id, { onDelete: 'restrict' }),
    role: workTechRole('role').notNull(),
    position: positioned(),
    // what the stack section says about it on this project; it starts as the catalog's text
    layer: varchar('layer', { length: 120 }),
    summary: text('summary'),
    whyUsed: text('why_used'),
    compareNote: text('compare_note'),
  },
  (t) => [
    unique('uniq_work_item_technology').on(t.workId, t.technologyId),
    index('idx_work_item_tech_order').on(t.workId, t.role, t.position),
    index('idx_work_item_tech_tech').on(t.technologyId),
  ],
);

/** "Compared with" for one technology on one project, in order (starts as the catalog's list) */
export const workItemTechnologyAlternatives = pgTable(
  'work_item_technology_alternatives',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workId: uuid('work_id')
      .notNull()
      .references(() => workItems.id, { onDelete: 'cascade' }),
    technologyId: uuid('technology_id')
      .notNull()
      .references(() => workTechnologies.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 120 }).notNull(),
    position: positioned(),
  },
  (t) => [index('idx_work_item_tech_alt_order').on(t.workId, t.technologyId, t.position)],
);

/** One card of a project's "Plugins & integrations" section: the job, then the plugins that do it */
export const workItemIntegrationGroups = pgTable(
  'work_item_integration_groups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workId: uuid('work_id')
      .notNull()
      .references(() => workItems.id, { onDelete: 'cascade' }),
    icon: varchar('icon', { length: 50 }),
    stage: varchar('stage', { length: 120 }), // "Capture enquiries"
    name: varchar('name', { length: 150 }).notNull(), // "Forms & lead capture"
    description: text('description'),
    position: positioned(),
  },
  (t) => [index('idx_work_item_integration_groups_order').on(t.workId, t.position)],
);

/** A plugin on a project, in one of its cards, with what it did there. Position runs across the cards. */
export const workItemIntegrations = pgTable(
  'work_item_integrations',
  {
    workId: uuid('work_id')
      .notNull()
      .references(() => workItems.id, { onDelete: 'cascade' }),
    integrationId: uuid('integration_id')
      .notNull()
      .references(() => workIntegrations.id, { onDelete: 'restrict' }),
    groupId: uuid('group_id').references(() => workItemIntegrationGroups.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 150 }), // empty: the plugin's name
    note: text('note'),
    position: positioned(),
  },
  (t) => [
    unique('uniq_work_item_integration').on(t.workId, t.integrationId),
    index('idx_work_item_integrations_order').on(t.workId, t.position),
    index('idx_work_item_integrations_integration').on(t.integrationId),
  ],
);

/** The project's own FAQ. None = the website writes the questions from the project's data */
export const workFaqs = pgTable(
  'work_faqs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workId: uuid('work_id')
      .notNull()
      .references(() => workItems.id, { onDelete: 'cascade' }),
    question: varchar('question', { length: 255 }).notNull(),
    answer: text('answer').notNull(),
    position: positioned(),
  },
  (t) => [index('idx_work_faqs_order').on(t.workId, t.position)],
);

/** The "Project workflow" steps, in order: the page numbers them 01, 02 … */
/** A feature of one project (A/B Testing, Property Listings …): written on the project, with its Lucide icon */
export const workProjectFeatures = pgTable(
  'work_project_features',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workId: uuid('work_id')
      .notNull()
      .references(() => workItems.id, { onDelete: 'cascade' }),
    icon: varchar('icon', { length: 50 }),
    name: varchar('name', { length: 150 }).notNull(),
    position: positioned(),
  },
  (t) => [index('idx_work_project_features_order').on(t.workId, t.position)],
);

export const workWorkflowSteps = pgTable(
  'work_workflow_steps',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workId: uuid('work_id')
      .notNull()
      .references(() => workItems.id, { onDelete: 'cascade' }),
    icon: varchar('icon', { length: 50 }),
    title: varchar('title', { length: 150 }).notNull(),
    description: text('description'),
    position: positioned(),
  },
  (t) => [index('idx_work_workflow_steps_order').on(t.workId, t.position)],
);

export type WorkItem = typeof workItems.$inferSelect;
