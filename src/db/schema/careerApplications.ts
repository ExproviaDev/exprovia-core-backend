import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { createdAt, updatedAt } from './_shared';
import { careerJobs } from './careers';
import { sites } from './sites';
import { users } from './users';

/*
 * Applications sent from the website's application form (POST /public/careers/applications), and what
 * HR does with them in the inbox. Plain columns, no jsonb: the form's
 * fields are fixed in code.
 *
 * The CV is a file on the server's disk (CV_STORAGE_DIR), never in the DB: cv_storage_key is its name
 * there, a random uuid, so the applicant's own file name never reaches a path.
 */

export const CAREER_APPLICATION_STATUSES = [
  'new',
  'reviewing',
  'interview',
  'offer',
  'hired',
  'rejected',
  'withdrawn',
] as const;
export type CareerApplicationStatus = (typeof CAREER_APPLICATION_STATUSES)[number];
export const careerApplicationStatus = pgEnum('career_application_status', CAREER_APPLICATION_STATUSES);

export const CAREER_APPLICATION_KINDS = ['job', 'open'] as const;
export const careerApplicationKind = pgEnum('career_application_kind', CAREER_APPLICATION_KINDS);

/** The CV types the form takes, found from the file's first bytes (never from its name or the browser) */
export const CAREER_CV_MIMES = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
} as const;

/** What a CV must be: in code, so nobody can loosen it by mistake */
export const CAREER_CV = { maxBytes: 5 * 1024 * 1024 } as const;

export const careerApplications = pgTable(
  'career_applications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** EXP-2026-00042: what the applicant and HR quote */
    reference: varchar('reference', { length: 20 }).notNull().unique(),
    siteId: uuid('site_id')
      .notNull()
      .references(() => sites.id, { onDelete: 'restrict' }),
    kind: careerApplicationKind('kind').notNull(),
    /** null for an open application. A job with applications is archived, never deleted */
    jobId: uuid('job_id').references(() => careerJobs.id, { onDelete: 'restrict' }),
    /** the job as it was when the applicant applied, from the DB (never what the browser sent) */
    jobTitleAtApply: varchar('job_title_at_apply', { length: 200 }),
    jobSlugAtApply: varchar('job_slug_at_apply', { length: 160 }),

    fullName: varchar('full_name', { length: 255 }).notNull(),
    email: varchar('email', { length: 254 }).notNull(),
    /** lowercased and trimmed: the duplicate check and the daily limit count by it */
    emailKey: varchar('email_key', { length: 254 }).notNull(),
    phone: varchar('phone', { length: 30 }),
    location: varchar('location', { length: 255 }),
    linkedinUrl: varchar('linkedin_url', { length: 500 }),
    portfolioUrl: varchar('portfolio_url', { length: 500 }),
    coverLetter: text('cover_letter'),

    /** when the applicant ticked the consent box (an application without it is refused) */
    consentAt: timestamp('consent_at', { withTimezone: true }),

    /** cv/<uuid>.<ext> under CV_STORAGE_DIR */
    cvStorageKey: varchar('cv_storage_key', { length: 80 }).notNull(),
    /** cleaned up, only for the download's file name */
    cvOriginalName: varchar('cv_original_name', { length: 200 }).notNull(),
    cvMime: varchar('cv_mime', { length: 100 }).notNull(),
    cvSize: integer('cv_size').notNull(),
    cvSha256: varchar('cv_sha256', { length: 64 }).notNull(),
    cvDeletedAt: timestamp('cv_deleted_at', { withTimezone: true }),

    status: careerApplicationStatus('status').notNull().default('new'),
    rating: smallint('rating'),
    assignedTo: uuid('assigned_to').references(() => users.id, { onDelete: 'set null' }),

    ipAddress: varchar('ip_address', { length: 64 }),
    userAgent: varchar('user_agent', { length: 500 }),
    candidateNotifiedAt: timestamp('candidate_notified_at', { withTimezone: true }),
    teamNotifiedAt: timestamp('team_notified_at', { withTimezone: true }),

    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('idx_career_applications_site').on(t.siteId, t.createdAt.desc(), t.id),
    index('idx_career_applications_job').on(t.jobId, t.status, t.createdAt),
    index('idx_career_applications_email').on(t.emailKey, t.jobId, t.createdAt),
    index('idx_career_applications_ip').on(t.ipAddress, t.createdAt),
    index('idx_career_applications_name_trgm').using('gin', t.fullName.op('gin_trgm_ops')),
    index('idx_career_applications_email_trgm').using('gin', t.email.op('gin_trgm_ops')),
    check('chk_career_applications_rating', sql`${t.rating} IS NULL OR ${t.rating} BETWEEN 1 AND 5`),
    check(
      'chk_career_applications_kind',
      sql`(${t.kind} = 'open') = (${t.jobId} IS NULL AND ${t.jobSlugAtApply} IS NULL)`,
    ),
  ],
);

export const CAREER_APPLICATION_EVENTS = [
  'created',
  'status',
  'rating',
  'assigned',
  'note',
  'email_sent',
  'cv_downloaded',
] as const;
export type CareerApplicationEvent = (typeof CAREER_APPLICATION_EVENTS)[number];
export const careerApplicationEvent = pgEnum('career_application_event', CAREER_APPLICATION_EVENTS);

/** The history of an application: who changed what and when (actor null = the system or the applicant) */
export const careerApplicationEvents = pgTable(
  'career_application_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => careerApplications.id, { onDelete: 'cascade' }),
    at: createdAt(),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    kind: careerApplicationEvent('kind').notNull(),
    fromStatus: careerApplicationStatus('from_status'),
    toStatus: careerApplicationStatus('to_status'),
    detail: varchar('detail', { length: 300 }),
  },
  (t) => [index('idx_career_application_events_app').on(t.applicationId, t.at)],
);

/** What HR writes about an applicant, for each other: never sent to the applicant */
export const careerApplicationNotes = pgTable(
  'career_application_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => careerApplications.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    body: text('body').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('idx_career_application_notes_app').on(t.applicationId, t.createdAt)],
);

/** The emails HR sent by hand from the inbox, with the text as it was sent (or the error when it was not) */
export const careerApplicationEmails = pgTable(
  'career_application_emails',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => careerApplications.id, { onDelete: 'cascade' }),
    /** the name of the template it started from, as it was then */
    template: varchar('template', { length: 80 }),
    to: varchar('to_email', { length: 254 }).notNull(),
    subject: varchar('subject', { length: 200 }).notNull(),
    body: text('body').notNull(),
    sentBy: uuid('sent_by').references(() => users.id, { onDelete: 'set null' }),
    sentAt: timestamp('sent_at', { withTimezone: true }).defaultNow().notNull(),
    resendId: varchar('resend_id', { length: 100 }),
    /** why it was not sent; null = sent */
    error: varchar('error', { length: 500 }),
  },
  (t) => [index('idx_career_application_emails_app').on(t.applicationId, t.sentAt)],
);

/** What an email from the inbox may carry. The total stays under the 10 MB limit of an admin request */
export const CAREER_MAIL_FILES = { maxFiles: 5, maxTotalBytes: 8 * 1024 * 1024 } as const;
export const CAREER_MAIL_MIMES = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg' } as const;

/** The files that went with an email (an offer letter …), kept as they were sent */
export const careerApplicationEmailFiles = pgTable(
  'career_application_email_files',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    emailId: uuid('email_id')
      .notNull()
      .references(() => careerApplicationEmails.id, { onDelete: 'cascade' }),
    position: smallint('position').notNull(),
    name: varchar('name', { length: 200 }).notNull(),
    mime: varchar('mime', { length: 100 }).notNull(),
    size: integer('size').notNull(),
    /** mail/<uuid>.<ext> under CV_STORAGE_DIR */
    storageKey: varchar('storage_key', { length: 80 }).notNull().unique(),
  },
  (t) => [index('idx_career_application_email_files_email').on(t.emailId, t.position)],
);

/**
 * The emails HR can start from. Two kinds of row:
 *   - status set, name null: the text of a status email HR changed. A status with no row uses the
 *     default in services/careerEmailTemplate.service.ts, so a new environment needs no seed
 *   - name set, status null: a template HR made (Offer letter, Second interview …)
 */
export const careerEmailTemplates = pgTable(
  'career_email_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    status: careerApplicationStatus('status').unique(),
    name: varchar('name', { length: 80 }),
    subject: varchar('subject', { length: 200 }).notNull(),
    body: text('body').notNull(),
    updatedAt: updatedAt(),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [
    uniqueIndex('uq_career_email_templates_name').on(sql`lower(${t.name})`),
    check('chk_career_email_templates_kind', sql`(${t.status} IS NULL) <> (${t.name} IS NULL)`),
  ],
);

/** EXP-<year>-<n>: one row per year; the insert takes the next number with UPDATE … RETURNING */
export const careerReferenceCounters = pgTable('career_reference_counters', {
  year: integer('year').primaryKey(),
  lastValue: bigint('last_value', { mode: 'number' }).notNull().default(0),
});

export type CareerApplication = typeof careerApplications.$inferSelect;
