import { z } from 'zod';
import {
  CAREER_CHOICE_TYPES,
  CAREER_EMPLOYMENTS,
  CAREER_JOB_STATUSES,
  CAREER_QUESTION_TYPES,
  CAREER_SALARY_UNITS,
  CAREER_WORKPLACES,
} from '../db/schema';
import { cursorParam, UUID_RE } from '../lib/cursor';
import { isRealDate } from '../lib/keyset';
import { paginationQuery, searchQuery } from '../lib/pagination';
import { isCountry, isKnownPlace } from '../services/careerPlaces.service';
import { slugSchema } from './common.validator';

/*
 * Careers: departments, job posts and their questions (dashboard → /admin/careers/*), and the job board
 * queries of the website (/public/careers/*). Plain text only: no HTML, no markup.
 */

/** "" and "   " mean "not provided": saved as null */
const blankToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const opt = <T extends z.ZodType>(schema: T) => z.preprocess(blankToNull, schema.nullable().optional());
const text = (max: number) => z.string().trim().min(1, 'Fill this in').max(max, `At most ${max} characters`);
const plain = (max: number) => z.string().trim().max(max, `At most ${max} characters`);

export const TONES = ['p', 's', 't'] as const;

/** A day as the website shows it: YYYY-MM-DD (UTC) that really exists */
export const dayString = z.string().trim().refine(isRealDate, 'Use a real date like 2027-02-15');

const countryCode = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase())
  .refine(isCountry, 'Pick a country from the list');

export const careerSlug = slugSchema.max(160, 'At most 160 characters');

// ───────── Departments ─────────

export const departmentSchema = z.object({
  slug: slugSchema.max(100, 'At most 100 characters'),
  label: text(120),
  tone: z.enum(TONES).default('p'),
});
export const updateDepartmentSchema = departmentSchema
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Send at least one field');

// ───────── Jobs ─────────

/** The levels a job can have, as the website shows them */
export const JOB_LEVELS = [
  'Entry level',
  'Junior',
  'Mid-level',
  'Senior',
  'Lead',
  'Manager',
  'Director',
] as const;

/** The currencies a salary can be in (ISO 4217) */
export const SALARY_CURRENCIES = [
  'USD',
  'EUR',
  'GBP',
  'BDT',
  'INR',
  'CAD',
  'AUD',
  'AED',
  'SAR',
  'SGD',
  'PKR',
  'MYR',
  'CHF',
  'SEK',
  'JPY',
] as const;

/** A city from the list (GET /admin/careers/places) */
const placeSchema = z
  .object({ city: text(120), region: opt(plain(120)), country: countryCode })
  .transform((p) => ({ city: p.city, region: p.region ?? null, country: p.country }))
  .refine(isKnownPlace, 'Pick a city from the list');

/**
 * The job's own fields (its lists and questions are saved apart). Not here, because the server makes them:
 * the location and salary lines of the website, and the posted date (the day it is published).
 */
const jobFields = {
  title: text(200),
  slug: careerSlug,
  departmentId: z.string().uuid('Pick a department'),
  summary: plain(600),
  workplace: z.enum(CAREER_WORKPLACES),
  employment: z.enum(CAREER_EMPLOYMENTS),
  level: z.union([z.enum(JOB_LEVELS), z.literal('')], 'Pick a level from the list'),
  experience: plain(100),
  baseSalaryCurrency: opt(z.enum(SALARY_CURRENCIES, 'Pick a currency from the list')),
  baseSalaryMin: opt(z.number().int('Use a whole number').min(0).max(100_000_000)),
  baseSalaryMax: opt(z.number().int('Use a whole number').min(0).max(100_000_000)),
  baseSalaryUnit: opt(z.enum(CAREER_SALARY_UNITS)),
  /** on-site and hybrid: the city of the office */
  place: placeSchema.nullable(),
  /** remote: the countries people can work from; none = anywhere */
  remoteCountries: z
    .array(countryCode)
    .max(250)
    .refine((v) => new Set(v).size === v.length, 'Each country only once'),
  closesAt: opt(dayString),
  urgent: z.boolean(),
  seoTitle: opt(plain(120)),
  seoDescription: opt(plain(320)),
};

export const createJobSchema = z.object({
  title: jobFields.title,
  slug: jobFields.slug,
  departmentId: jobFields.departmentId,
});
export const updateJobSchema = z
  .object(jobFields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Send at least one field');
export type UpdateJobInput = z.infer<typeof updateJobSchema>;

export const placesQuery = z.object({ q: searchQuery });

/** The lists of lines a job has, by the name in its URL (PUT /admin/careers/jobs/:id/lists/:list) */
export const JOB_LINE_LISTS = [
  'about',
  'responsibilities',
  'requirements',
  'nice-to-have',
  'skills',
] as const;
export type JobLineList = (typeof JOB_LINE_LISTS)[number];
export const jobListParam = z.object({ id: z.string().uuid(), list: z.enum(JOB_LINE_LISTS) });

const lines = (max: number, count: number) =>
  z.object({ items: z.array(text(max)).max(count, `At most ${count} lines`) });

/** The body of each list: plain lines, in the order to show them */
export const JOB_LIST_BODY: Record<JobLineList, z.ZodType<{ items: string[] }>> = {
  about: lines(3000, 10),
  responsibilities: lines(2000, 20),
  requirements: lines(2000, 20),
  'nice-to-have': lines(2000, 20),
  skills: z.object({
    items: z
      .array(text(60))
      .max(30, 'At most 30 skills')
      .refine((v) => new Set(v.map((s) => s.toLowerCase())).size === v.length, 'Each skill only once'),
  }),
};

/** One extra question of the application form (a job's own or the site's) */
export const questionSchema = z
  .object({
    /** what the website sends the answer under: lowercase letters, numbers and hyphens */
    key: z
      .string()
      .trim()
      .regex(/^[a-z][a-z0-9-]{0,59}$/, 'Use lowercase letters, numbers and hyphens, starting with a letter'),
    label: text(300),
    type: z.enum(CAREER_QUESTION_TYPES),
    required: z.boolean().default(false),
    maxLength: opt(z.number().int().min(1).max(5000)),
    options: z.array(text(200)).max(30, 'At most 30 options').default([]),
  })
  .superRefine((q, ctx) => {
    const choice = CAREER_CHOICE_TYPES.includes(q.type);
    if (choice && q.options.length < 2)
      ctx.addIssue({ code: 'custom', path: ['options'], message: 'Add at least two options' });
    if (!choice && q.options.length)
      ctx.addIssue({
        code: 'custom',
        path: ['options'],
        message: 'Only select, radio and checkbox questions have options',
      });
    if (new Set(q.options.map((o) => o.toLowerCase())).size !== q.options.length)
      ctx.addIssue({ code: 'custom', path: ['options'], message: 'Each option only once' });
    if (q.maxLength != null && !['text', 'textarea'].includes(q.type))
      ctx.addIssue({
        code: 'custom',
        path: ['maxLength'],
        message: 'Only text and textarea questions have a length limit',
      });
  });
export type QuestionInput = z.infer<typeof questionSchema>;

export const questionsSchema = z.object({
  items: z
    .array(questionSchema)
    .max(20, 'At most 20 questions')
    .superRefine((items, ctx) => {
      const seen = new Set<string>();
      items.forEach((q, i) => {
        if (seen.has(q.key))
          ctx.addIssue({ code: 'custom', path: [i, 'key'], message: 'Each key only once' });
        seen.add(q.key);
      });
    }),
});

export const adminJobListQuery = paginationQuery.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(CAREER_JOB_STATUSES).optional(),
  departmentId: z.string().uuid().optional(),
  siteId: z.string().uuid().optional(),
});

export const duplicateJobSchema = z.object({ slug: careerSlug.optional(), title: text(200).optional() });

// ───────── Public: the job board ─────────

/** The labels the website sends and gets back */
export const WORKPLACE_LABEL = { remote: 'Remote', hybrid: 'Hybrid', on_site: 'On-site' } as const;
export const EMPLOYMENT_LABEL = {
  full_time: 'Full-time',
  part_time: 'Part-time',
  contract: 'Contract',
  internship: 'Internship',
} as const;
const fromLabel = <K extends string>(map: Record<K, string>) => {
  const back = Object.fromEntries(Object.entries(map).map(([k, v]) => [v, k])) as Record<string, K>;
  return z
    .string()
    .refine((v) => v in back, `One of: ${Object.values(map).join(', ')}`)
    .transform((v) => back[v]!);
};

/** closing = the first to close first; title = A to Z */
export const CAREER_JOB_SORTS = ['newest', 'oldest', 'closing', 'title'] as const;
export type CareerJobSort = (typeof CAREER_JOB_SORTS)[number];
/** Where a page of the job board stopped: its sort, and the last job's key (a day, or the title) and id */
export type CareerJobCursor = { sort: CareerJobSort; key: string; id: string };

export const publicJobsQuery = z
  .object({
    department: z
      .string()
      .trim()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'A department id from GET /careers/departments')
      .max(100)
      .optional(),
    workplace: fromLabel(WORKPLACE_LABEL).optional(),
    employment: fromLabel(EMPLOYMENT_LABEL).optional(),
    q: searchQuery,
    /** leave this job out (the job page's "Other open positions") */
    exclude: careerSlug.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    sort: z.enum(CAREER_JOB_SORTS).default('newest'),
    cursor: cursorParam<CareerJobCursor>(([by, key, id]) => {
      const sort = CAREER_JOB_SORTS.find((v) => v === by);
      if (!sort || typeof key !== 'string' || typeof id !== 'string' || !UUID_RE.test(id)) return null;
      return (sort === 'title' ? !key.includes('\0') : isRealDate(key)) ? { sort, key, id } : null;
    }).optional(),
  })
  .refine((q) => !q.cursor || q.cursor.sort === q.sort, {
    path: ['cursor'],
    message: 'This cursor belongs to another sort: start again without it',
  });
export type PublicJobsQuery = z.infer<typeof publicJobsQuery>;

export const jobSlugParam = z.object({ slug: careerSlug });
