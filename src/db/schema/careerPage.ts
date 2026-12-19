import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, pgTable, text, unique, uuid, varchar } from 'drizzle-orm/pg-core';
import { createdAt, updatedAt } from './_shared';
import { sites } from './sites';
import { users } from './users';

/*
 * The careers page of a website (/careers: hero, openings, benefits, why, values, process, FAQ, and the
 * headings of every job page) and its application form settings. One row per website plus one child
 * table per list (ordered by position). Plain columns, no jsonb. HR writes them in the dashboard.
 */

const positioned = () => integer('position').notNull().default(0);
const siteRef = () =>
  uuid('site_id')
    .notNull()
    .references(() => sites.id, { onDelete: 'cascade' });
const str = (name: string, length: number) => varchar(name, { length }).notNull().default('');

/** The longest text of each careers page field: the column and the validator use the same numbers */
export const CAREER_PAGE_MAX = {
  seoTitle: 120,
  seoDescription: 320,
  kick: 80,
  title: 200,
  text: 600,
  small: 120,
  label: 60,
  captionTitle: 120,
  captionText: 300,
  heading: 80,
  note: 300,
  alt: 300,
  email: 254,
  url: 2000,
} as const;
const M = CAREER_PAGE_MAX;

export const careerPages = pgTable(
  'career_pages',
  {
    siteId: uuid('site_id')
      .primaryKey()
      .references(() => sites.id, { onDelete: 'cascade' }),
    seoTitle: str('seo_title', M.seoTitle),
    seoDescription: str('seo_description', M.seoDescription),
    /** off until the jobs are real: the website then asks search engines not to index /careers */
    indexable: boolean('indexable').notNull().default(false),

    heroKickHiring: str('hero_kick_hiring', M.small), // "{count} open roles"
    heroKickNone: str('hero_kick_none', M.small),
    heroTitle: str('hero_title', M.title),
    heroTitleHighlight: str('hero_title_highlight', M.small),
    heroText: str('hero_text', M.text),
    statsLinkSmall: str('stats_link_small', M.small),
    statsLinkLabel: str('stats_link_label', M.small),

    openingsKick: str('openings_kick', M.kick),
    openingsTitle: str('openings_title', M.title),
    openingsText: str('openings_text', M.text),

    openAppEnabled: boolean('open_app_enabled').notNull().default(false),
    openAppTitle: str('open_app_title', M.title),
    openAppText: str('open_app_text', M.text),
    openAppButtonLabel: str('open_app_button_label', M.label),
    openAppEmail: str('open_app_email', M.email),

    benefitsKick: str('benefits_kick', M.kick),
    benefitsTitle: str('benefits_title', M.title),
    benefitsText: str('benefits_text', M.text),

    whyKick: str('why_kick', M.kick),
    whyTitle: str('why_title', M.title),
    whyText: str('why_text', M.text),
    whyImageUrl: varchar('why_image_url', { length: M.url }),
    whyImageAlt: str('why_image_alt', M.alt),
    whyImageWidth: integer('why_image_width'),
    whyImageHeight: integer('why_image_height'),
    whyCaptionTitle: str('why_caption_title', M.captionTitle),
    whyCaptionText: str('why_caption_text', M.captionText),

    valuesKick: str('values_kick', M.kick),
    valuesTitle: str('values_title', M.title),
    valuesText: str('values_text', M.text),

    processKick: str('process_kick', M.kick),
    processTitle: str('process_title', M.title),
    processText: str('process_text', M.text),
    processFinishTitle: str('process_finish_title', M.captionTitle),
    processFinishText: str('process_finish_text', M.captionText),

    faqKick: str('faq_kick', M.kick),
    faqTitle: str('faq_title', M.title),
    faqText: str('faq_text', M.text),

    // the headings of every job page (/careers/<slug>)
    jpAbout: str('jp_about', M.heading),
    jpResponsibilities: str('jp_responsibilities', M.heading),
    jpRequirements: str('jp_requirements', M.heading),
    jpNiceToHave: str('jp_nice_to_have', M.heading),
    jpSkills: str('jp_skills', M.heading),
    jpOffer: str('jp_offer', M.heading),
    jpOverview: str('jp_overview', M.heading),
    jpProcess: str('jp_process', M.heading),
    jpOthers: str('jp_others', M.heading),

    // the apply block of a job page
    applyKick: str('apply_kick', M.kick),
    applyTitle: str('apply_title', M.title), // "Apply for {job}"
    applyText: str('apply_text', M.text),
    applyEmailNote: str('apply_email_note', M.note), // "… or email {email}"

    // settings: never sent to the website
    /** who hears about a new application; null = nobody */
    hiringEmail: varchar('hiring_email', { length: M.email }),
    /** not used: applications are kept until HR deletes them. For an automatic clean-up, if one is wanted later */
    retentionMonths: integer('retention_months').notNull().default(12),

    updatedAt: updatedAt(),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [
    check('chk_career_pages_retention', sql`${t.retentionMonths} BETWEEN 1 AND 60`),
    check(
      'chk_career_pages_why_size',
      sql`(${t.whyImageWidth} IS NULL) = (${t.whyImageHeight} IS NULL) AND coalesce(${t.whyImageWidth}, 1) > 0 AND coalesce(${t.whyImageHeight}, 1) > 0`,
    ),
  ],
);

const toneCheck = (name: string, tone: unknown) => check(name, sql`${tone} IN ('p', 's', 't')`);

/** The 3 pictures of the hero, each with an optional chip (icon and text together, or neither) */
export const careerPageGallery = pgTable(
  'career_page_gallery',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    siteId: siteRef(),
    position: positioned(),
    imageUrl: varchar('image_url', { length: M.url }).notNull(),
    imageAlt: str('image_alt', M.alt),
    imageWidth: integer('image_width'),
    imageHeight: integer('image_height'),
    chipIcon: varchar('chip_icon', { length: 60 }),
    chipText: varchar('chip_text', { length: 80 }),
  },
  (t) => [
    index('idx_career_page_gallery_site').on(t.siteId, t.position),
    check('chk_career_page_gallery_chip', sql`(${t.chipIcon} IS NULL) = (${t.chipText} IS NULL)`),
    check('chk_career_page_gallery_size', sql`(${t.imageWidth} IS NULL) = (${t.imageHeight} IS NULL)`),
  ],
);

/** A card list with an icon and a colour: benefits (also a job page's "What we offer"), why, values */
const iconCards = (name: string) =>
  pgTable(
    name,
    {
      id: uuid('id').primaryKey().defaultRandom(),
      siteId: siteRef(),
      position: positioned(),
      title: varchar('title', { length: 120 }).notNull(),
      text: varchar('text', { length: 600 }).notNull().default(''),
      icon: varchar('icon', { length: 60 }).notNull(),
      tone: varchar('tone', { length: 1 }).notNull().default('p'),
    },
    (t) => [index(`idx_${name}_site`).on(t.siteId, t.position), toneCheck(`chk_${name}_tone`, t.tone)],
  );

export const careerPageBenefits = iconCards('career_page_benefits');
export const careerPageReasons = iconCards('career_page_reasons');
export const careerPageValues = iconCards('career_page_values');

/** How we hire: the steps on /careers, and the sidebar of every job page */
export const careerPageProcessSteps = pgTable(
  'career_page_process_steps',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    siteId: siteRef(),
    position: positioned(),
    title: varchar('title', { length: 120 }).notNull(),
    text: varchar('text', { length: 600 }).notNull().default(''),
    focus: varchar('focus', { length: 120 }).notNull().default(''), // "Focus: culture fit"
    icon: varchar('icon', { length: 60 }).notNull(),
    tone: varchar('tone', { length: 1 }).notNull().default('p'),
  },
  (t) => [
    index('idx_career_page_process_steps_site').on(t.siteId, t.position),
    toneCheck('chk_career_page_process_steps_tone', t.tone),
  ],
);

export const careerPageFaqs = pgTable(
  'career_page_faqs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    siteId: siteRef(),
    position: positioned(),
    question: varchar('question', { length: 300 }).notNull(),
    answer: varchar('answer', { length: 2000 }).notNull(),
  },
  (t) => [index('idx_career_page_faqs_site').on(t.siteId, t.position)],
);

/** The "before you apply" checklist of a job page's apply block */
export const careerApplyChecklist = pgTable(
  'career_apply_checklist',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    siteId: siteRef(),
    position: positioned(),
    title: varchar('title', { length: 120 }).notNull(),
    text: varchar('text', { length: 600 }).notNull().default(''),
    icon: varchar('icon', { length: 60 }).notNull(),
  },
  (t) => [index('idx_career_apply_checklist_site').on(t.siteId, t.position)],
);

// ───────── The application form ─────────

/**
 * The form's own texts. The CV rules (always required, 5 MB, pdf/doc/docx) are in code, not here, so
 * nobody can loosen them by mistake.
 */
export const careerFormSettings = pgTable('career_form_settings', {
  siteId: uuid('site_id')
    .primaryKey()
    .references(() => sites.id, { onDelete: 'cascade' }),
  cvLabel: str('cv_label', 120),
  cvHint: str('cv_hint', 300),
  successTitle: str('success_title', 200),
  successText: str('success_text', 600),
  updatedAt: updatedAt(),
});

/** The 7 usual fields of the form, by name; fullName and email are always on and required */
export const CAREER_FORM_FIELDS = [
  'fullName',
  'email',
  'phone',
  'location',
  'linkedinUrl',
  'portfolioUrl',
  'coverLetter',
] as const;
export type CareerFormFieldName = (typeof CAREER_FORM_FIELDS)[number];
/** The longest answer the API ever takes for each field: a site may set a lower limit, never a higher one */
export const CAREER_FORM_FIELD_MAX: Record<CareerFormFieldName, number> = {
  fullName: 255,
  email: 254,
  phone: 30,
  location: 255,
  linkedinUrl: 500,
  portfolioUrl: 500,
  coverLetter: 5000,
};

export const careerFormFields = pgTable(
  'career_form_fields',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    siteId: siteRef(),
    name: varchar('name', { length: 30 }).notNull(),
    position: positioned(),
    label: varchar('label', { length: 120 }).notNull(),
    placeholder: str('placeholder', 200),
    required: boolean('required').notNull().default(false),
    enabled: boolean('enabled').notNull().default(true),
    maxLength: integer('max_length').notNull(),
  },
  (t) => [
    unique('uq_career_form_field').on(t.siteId, t.name),
    check(
      'chk_career_form_fields_name',
      sql`${t.name} IN ('fullName', 'email', 'phone', 'location', 'linkedinUrl', 'portfolioUrl', 'coverLetter')`,
    ),
    check('chk_career_form_fields_max', sql`${t.maxLength} BETWEEN 1 AND 5000`),
    check(
      'chk_career_form_fields_core',
      sql`${t.name} NOT IN ('fullName', 'email') OR (${t.required} AND ${t.enabled})`,
    ),
  ],
);

/**
 * Every consent text a website has asked applicants to agree to. A row is never changed: a new text is
 * a new version (1, 2, 3 … per website), and an application keeps the id of the one it agreed to.
 */
export const careerConsentVersions = pgTable(
  'career_consent_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    siteId: siteRef(),
    version: integer('version').notNull(),
    text: text('text').notNull(),
    createdAt: createdAt(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [
    unique('uq_career_consent_version').on(t.siteId, t.version),
    check('chk_career_consent_text', sql`length(${t.text}) BETWEEN 1 AND 3000`),
  ],
);

export type CareerPage = typeof careerPages.$inferSelect;
export type CareerConsentVersion = typeof careerConsentVersions.$inferSelect;
