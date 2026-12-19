import { z } from 'zod';
import { CAREER_APPLICATION_KINDS, CAREER_APPLICATION_STATUSES } from '../db/schema/careerApplications';
import { CAREER_FORM_FIELD_MAX } from '../db/schema/careerPage';
import { paginationQuery, searchQuery } from '../lib/pagination';
import { CAREER_PLACEHOLDER_RE, CAREER_PLACEHOLDERS } from '../services/careerEmailTemplate.service';

/*
 * POST /public/careers/applications (multipart). Only the known keys are read: anything else the form
 * sends is ignored. jobTitle is read by nobody: the job's title always comes from the DB.
 * An empty text box counts as not sent.
 */

export const OPEN_APPLICATION = 'open-application';

const blank = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const opt = <T extends z.ZodType>(schema: T) => z.preprocess(blank, schema.optional());
const max = (n: number) => `At most ${n} characters`;
const link = (n: number) =>
  z
    .string()
    .trim()
    .max(n, max(n))
    .refine(
      (v) => /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(v) && URL.canParse(v),
      'Enter a full link (https://…)',
    );

const M = CAREER_FORM_FIELD_MAX;
export const applicationFieldsSchema = z.object({
  /** a job's slug, or open-application, or none (= open application). Checked against the DB */
  job: z.string().optional(),
  fullName: z
    .string({ error: 'Fill this in' })
    .trim()
    .min(2, 'Enter your full name')
    .max(M.fullName, max(M.fullName)),
  email: z
    .string({ error: 'Fill this in' })
    .trim()
    .max(M.email, max(M.email))
    .email('Enter a valid email address'),
  phone: opt(
    z
      .string()
      .trim()
      .regex(/^[+0-9 ()-]{6,30}$/, 'Enter a phone number: digits, spaces, + ( ) and -'),
  ),
  location: opt(z.string().trim().max(M.location, max(M.location))),
  linkedinUrl: opt(link(M.linkedinUrl)),
  portfolioUrl: opt(link(M.portfolioUrl)),
  coverLetter: opt(z.string().trim().max(M.coverLetter, max(M.coverLetter))),
  consent: z.literal('true', { error: 'Agree to this to apply' }),
  /** a JSON object: { "<question key>": "…" | ["…"] | number | boolean } */
  answers: opt(z.string().max(100_000)),
  /** honeypot: a person never sees it, so anything here is a bot */
  website: z.string().optional(),
});
export type ApplicationFields = z.infer<typeof applicationFieldsSchema>;

/** The keys read from the multipart body; the rest is ignored */
export const APPLICATION_KEYS = [...Object.keys(applicationFieldsSchema.shape), 'cv'] as const;

export const answerValue = z.union([
  z.string().max(10_000),
  z.array(z.string().max(500)).max(50),
  z.number(),
  z.boolean(),
  z.null(),
]);
export const answersObject = z.record(z.string().max(60), answerValue);
export type AnswerValue = z.infer<typeof answerValue>;

// ───────── Admin: the inbox ─────────

/** Sorted newest first, always. from / to are moments (the dashboard sends its own day's start and end) */
export const applicationListQuery = paginationQuery
  .extend({
    siteId: z.string().uuid().optional(),
    jobId: z.string().uuid().optional(),
    kind: z.enum(CAREER_APPLICATION_KINDS).optional(),
    status: z.enum(CAREER_APPLICATION_STATUSES).optional(),
    /** a reviewer's id, or "none" = nobody yet */
    assignedTo: z.union([z.literal('none'), z.string().uuid()]).optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    /** name, email or reference */
    q: searchQuery,
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, {
    message: '"from" must be before "to"',
    path: ['from'],
  });
export type ApplicationFilter = Omit<z.infer<typeof applicationListQuery>, 'cursor' | 'limit'>;

/** Only what is sent changes; null clears the rating or the reviewer */
export const updateApplicationSchema = z
  .object({
    status: z.enum(CAREER_APPLICATION_STATUSES),
    rating: z.number().int().min(1, '1 to 5').max(5, '1 to 5').nullable(),
    assignedTo: z.string().uuid().nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Send at least one field');

export const applicationNoteSchema = z.object({
  body: z.string().trim().min(1, 'Write a note').max(5000, max(5000)),
});

const mailSubject = z.string().trim().min(1, 'Fill this in').max(200, max(200));
const mailBody = z.string().trim().min(1, 'Fill this in').max(10_000, max(10_000));
/** Sent as it is: a {{word}} still in it would reach the applicant like that */
const filledIn = (v: string) => !/\{\{|\}\}/.test(v);
const LEFTOVER = 'Replace the {{…}} words before sending';

export const applicationEmailSchema = z.object({
  subject: mailSubject.refine(filledIn, LEFTOVER),
  body: mailBody.refine(filledIn, LEFTOVER),
  /** the template it started from, for the log */
  template: z.enum(CAREER_APPLICATION_STATUSES).optional(),
});

export const emailDraftQuery = z.object({ status: z.enum(CAREER_APPLICATION_STATUSES).optional() });

const knownWords = (v: string) =>
  [...v.matchAll(CAREER_PLACEHOLDER_RE)].every(([, word]) =>
    (CAREER_PLACEHOLDERS as readonly string[]).includes(word!),
  ) && filledIn(v.replace(CAREER_PLACEHOLDER_RE, ''));
const WORDS = `Use only ${CAREER_PLACEHOLDERS.map((p) => `{{${p}}}`).join(', ')}`;

export const templateStatusParam = z.object({ status: z.enum(CAREER_APPLICATION_STATUSES) });
export const emailTemplateSchema = z.object({
  subject: mailSubject.refine(knownWords, WORDS),
  body: mailBody.refine(knownWords, WORDS),
});
