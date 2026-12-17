import { sql } from 'drizzle-orm';
import {
  boolean,
  char,
  check,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { createdAt, updatedAt } from './_shared';
import { sites } from './sites';
import { users } from './users';

/*
 * Careers: departments and job posts (the website's /careers and /careers/<slug>). HR writes them in the
 * dashboard. Plain columns and one child table per list (ordered by position), no jsonb.
 *
 * Which website shows a job: career_job_sites (HR picks it on the job's Websites tab). Jobs are not in
 * content_site_mappings, because Mappings belongs to content writers and a job list has no hand-made
 * order: the newest posted first.
 */

const positioned = () => integer('position').notNull().default(0);

export const CAREER_JOB_STATUSES = ['draft', 'published', 'closed', 'archived'] as const;
export type CareerJobStatus = (typeof CAREER_JOB_STATUSES)[number];
export const careerJobStatus = pgEnum('career_job_status', CAREER_JOB_STATUSES);

/** Stored values; the website gets the label next to each one (careerJobPage.service.ts) */
export const CAREER_WORKPLACES = ['remote', 'hybrid', 'on_site'] as const;
export const careerWorkplace = pgEnum('career_workplace', CAREER_WORKPLACES);
export const CAREER_EMPLOYMENTS = ['full_time', 'part_time', 'contract', 'internship'] as const;
export const careerEmployment = pgEnum('career_employment', CAREER_EMPLOYMENTS);
export const CAREER_SALARY_UNITS = ['HOUR', 'DAY', 'WEEK', 'MONTH', 'YEAR'] as const;
export const careerSalaryUnit = pgEnum('career_salary_unit', CAREER_SALARY_UNITS);
export const CAREER_CLOSED_REASONS = ['manual', 'expired'] as const;
export const careerClosedReason = pgEnum('career_closed_reason', CAREER_CLOSED_REASONS);

export const CAREER_QUESTION_TYPES = [
  'text',
  'textarea',
  'select',
  'radio',
  'checkbox',
  'url',
  'number',
  'yesno',
] as const;
export type CareerQuestionType = (typeof CAREER_QUESTION_TYPES)[number];
export const careerQuestionType = pgEnum('career_question_type', CAREER_QUESTION_TYPES);
/** The question types whose answer is one (or, checkbox, several) of its options */
export const CAREER_CHOICE_TYPES: readonly CareerQuestionType[] = ['select', 'radio', 'checkbox'];

/** A department: the job board's tabs (All teams / AI Engineering / …). One list for every website. */
export const careerDepartments = pgTable(
  'career_departments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: varchar('slug', { length: 100 }).notNull().unique(), // the website's department id
    label: varchar('label', { length: 120 }).notNull(),
    tone: varchar('tone', { length: 1 }).notNull().default('p'),
    position: positioned(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [check('chk_career_departments_tone', sql`${t.tone} IN ('p', 's', 't')`)],
);

export const careerJobs = pgTable(
  'career_jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: varchar('slug', { length: 160 }).notNull().unique(),
    title: varchar('title', { length: 200 }).notNull(),
    departmentId: uuid('department_id')
      .notNull()
      .references(() => careerDepartments.id, { onDelete: 'restrict' }),
    summary: text('summary').notNull().default(''),
    location: varchar('location', { length: 200 }).notNull().default(''), // as shown: "Anywhere (UTC-6 to UTC+6)"
    workplace: careerWorkplace('workplace').notNull().default('remote'),
    employment: careerEmployment('employment').notNull().default('full_time'),
    level: varchar('level', { length: 100 }).notNull().default(''),
    experience: varchar('experience', { length: 100 }).notNull().default(''),
    salary: varchar('salary', { length: 120 }), // as shown: "$70k – $95k / year"; null = not shown
    // for the search engines' JobPosting: all four or none
    baseSalaryCurrency: char('base_salary_currency', { length: 3 }),
    baseSalaryMin: integer('base_salary_min'),
    baseSalaryMax: integer('base_salary_max'),
    baseSalaryUnit: careerSalaryUnit('base_salary_unit'),
    jobCity: varchar('job_city', { length: 120 }),
    jobRegion: varchar('job_region', { length: 120 }),
    jobCountry: char('job_country', { length: 2 }), // ISO 3166-1 alpha-2
    postedAt: date('posted_at', { mode: 'string' }), // set at the first publish when empty
    closesAt: date('closes_at', { mode: 'string' }), // open through this day (UTC); null = no end
    urgent: boolean('urgent').notNull().default(false), // "Hiring fast"
    seoTitle: varchar('seo_title', { length: 120 }),
    seoDescription: varchar('seo_description', { length: 320 }),
    status: careerJobStatus('status').notNull().default('draft'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closedReason: careerClosedReason('closed_reason'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('idx_career_jobs_board').on(t.status, t.postedAt, t.id), // the public list, newest first
    index('idx_career_jobs_department').on(t.departmentId),
    index('idx_career_jobs_updated').on(t.updatedAt),
    index('idx_career_jobs_title_trgm').using('gin', t.title.op('gin_trgm_ops')),
    check(
      'chk_career_jobs_base_salary',
      sql`(${t.baseSalaryCurrency} IS NULL AND ${t.baseSalaryMin} IS NULL AND ${t.baseSalaryMax} IS NULL AND ${t.baseSalaryUnit} IS NULL)
        OR (${t.baseSalaryCurrency} IS NOT NULL AND ${t.baseSalaryMin} IS NOT NULL AND ${t.baseSalaryMax} IS NOT NULL AND ${t.baseSalaryUnit} IS NOT NULL
            AND ${t.baseSalaryMin} >= 0 AND ${t.baseSalaryMin} <= ${t.baseSalaryMax})`,
    ),
    check(
      'chk_career_jobs_dates',
      sql`${t.closesAt} IS NULL OR ${t.postedAt} IS NULL OR ${t.closesAt} >= ${t.postedAt}`,
    ),
  ],
);

/** The websites that show a job (only while it is open: careerOpen.ts) */
export const careerJobSites = pgTable(
  'career_job_sites',
  {
    jobId: uuid('job_id')
      .notNull()
      .references(() => careerJobs.id, { onDelete: 'cascade' }),
    siteId: uuid('site_id')
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.jobId, t.siteId] }), index('idx_career_job_sites_site').on(t.siteId)],
);

/** One list of lines of a job (about, what you'll do, …): one table each, in position order */
function jobLines(name: string, max = 2000) {
  return pgTable(
    name,
    {
      id: uuid('id').primaryKey().defaultRandom(),
      jobId: uuid('job_id')
        .notNull()
        .references(() => careerJobs.id, { onDelete: 'cascade' }),
      position: positioned(),
      text: varchar('text', { length: max }).notNull(),
    },
    (t) => [index(`idx_${name}_job`).on(t.jobId, t.position)],
  );
}

export const careerJobAbout = jobLines('career_job_about', 3000);
export const careerJobResponsibilities = jobLines('career_job_responsibilities');
export const careerJobRequirements = jobLines('career_job_requirements');
export const careerJobNiceToHave = jobLines('career_job_nice_to_have');
export const careerJobSkills = pgTable(
  'career_job_skills',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => careerJobs.id, { onDelete: 'cascade' }),
    position: positioned(),
    text: varchar('text', { length: 60 }).notNull(),
  },
  (t) => [
    index('idx_career_job_skills_job').on(t.jobId, t.position),
    index('idx_career_job_skills_text_trgm').using('gin', t.text.op('gin_trgm_ops')), // ?q= finds skills
  ],
);
export const careerJobRemoteCountries = pgTable(
  'career_job_remote_countries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => careerJobs.id, { onDelete: 'cascade' }),
    position: positioned(),
    country: char('country', { length: 2 }).notNull(),
  },
  (t) => [unique('uq_career_job_remote_country').on(t.jobId, t.country)],
);

/**
 * The extra questions of the application form: a job's own (job_id) or every application's on one
 * website (site_id, the Application form page). key is what the website sends the answer under.
 */
export const careerQuestions = pgTable(
  'career_questions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    jobId: uuid('job_id').references(() => careerJobs.id, { onDelete: 'cascade' }),
    siteId: uuid('site_id').references(() => sites.id, { onDelete: 'cascade' }),
    position: positioned(),
    key: varchar('key', { length: 60 }).notNull(),
    label: varchar('label', { length: 300 }).notNull(),
    type: careerQuestionType('type').notNull(),
    required: boolean('required').notNull().default(false),
    maxLength: integer('max_length'),
  },
  (t) => [
    index('idx_career_questions_job').on(t.jobId, t.position),
    index('idx_career_questions_site').on(t.siteId, t.position),
    check('chk_career_questions_owner', sql`(${t.jobId} IS NULL) <> (${t.siteId} IS NULL)`),
    check(
      'chk_career_questions_max_length',
      sql`${t.maxLength} IS NULL OR ${t.maxLength} BETWEEN 1 AND 5000`,
    ),
  ],
);

export const careerQuestionOptions = pgTable(
  'career_question_options',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    questionId: uuid('question_id')
      .notNull()
      .references(() => careerQuestions.id, { onDelete: 'cascade' }),
    position: positioned(),
    label: varchar('label', { length: 200 }).notNull(), // shown, and sent back as the answer
  },
  (t) => [
    index('idx_career_question_options_question').on(t.questionId, t.position),
    unique('uq_career_question_option').on(t.questionId, t.label),
  ],
);

export type CareerJob = typeof careerJobs.$inferSelect;
export type CareerDepartment = typeof careerDepartments.$inferSelect;
