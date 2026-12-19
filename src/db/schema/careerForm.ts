import { sql } from 'drizzle-orm';
import { boolean, check, integer, pgTable, text, unique, uuid, varchar } from 'drizzle-orm/pg-core';
import { createdAt, updatedAt } from './_shared';
import { sites } from './sites';
import { users } from './users';

/*
 * The application form of a website: its texts and settings, its 7 usual fields and the consent texts.
 * The texts of /careers itself live in the website's code, not here. Plain columns, no jsonb.
 */

const positioned = () => integer('position').notNull().default(0);
const siteRef = () =>
  uuid('site_id')
    .notNull()
    .references(() => sites.id, { onDelete: 'cascade' });
const str = (name: string, length: number) => varchar(name, { length }).notNull().default('');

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
  /** off: an application without a job is refused (404 JOB_CLOSED) */
  openApplications: boolean('open_applications').notNull().default(false),
  /** who hears about a new application, and the reply-to of our emails; never sent to the website */
  hiringEmail: varchar('hiring_email', { length: 254 }),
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

export type CareerConsentVersion = typeof careerConsentVersions.$inferSelect;
