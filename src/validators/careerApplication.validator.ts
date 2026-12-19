import { z } from 'zod';
import { CAREER_APPLICATION_KINDS, CAREER_APPLICATION_STATUSES } from '../db/schema/careerApplications';
import { paginationQuery, searchQuery } from '../lib/pagination';
import {
  CAREER_PLACEHOLDER_RE,
  CAREER_PLACEHOLDERS,
  isStatusName,
} from '../services/careerEmailTemplate.service';

/*
 * What POST /public/careers/applications (multipart) takes, all of it here in code: nobody can change it
 * from the dashboard. Only these keys are read, anything else the form sends is ignored (jobTitle too:
 * the job's title always comes from the DB). An empty text box counts as not sent. The limits are the
 * website form's own (its jobApplication.schema.ts), and the columns'.
 */

export const OPEN_APPLICATION = 'open-application';

/** Characters no keyboard types: Postgres refuses a NUL, and the others can hide text */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const hasControlChars = (v: string) => CONTROL.test(v);
const ODD = 'Remove the characters that cannot be shown';

const blank = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const opt = <T extends z.ZodType>(schema: T) => z.preprocess(blank, schema.optional());
/** A text of several lines */
const text = (max: number) =>
  z
    .string({ error: 'Fill this in' })
    .trim()
    .overwrite((v) => v.replace(/\r\n?/g, '\n')) // a multipart form sends every line break as \r\n
    .max(max, `At most ${max} characters`)
    .refine((v) => !hasControlChars(v), ODD);
/** A text of one line */
const line = (max: number) => text(max).refine((v) => !/[\n\t]/.test(v), 'Use one line');
const isWebLink = (v: string) => /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(v) && URL.canParse(v);
const link = line(500).refine(isWebLink, 'Enter a full link (https://…)');

export const applicationFieldsSchema = z.object({
  /** a job's slug, or open-application, or none (= open application). Checked against the DB */
  job: z.string().optional(),
  fullName: line(255).min(2, 'Enter your full name'),
  email: line(254).email('Enter a valid email address'),
  phone: opt(line(30).regex(/^[+0-9 ()-]{6,30}$/, 'Enter a phone number: digits, spaces, + ( ) and -')),
  location: opt(line(255)),
  linkedinUrl: opt(link),
  portfolioUrl: opt(link),
  coverLetter: opt(text(5000)),
  consent: z.literal('true', { error: 'Agree to this to apply' }),
  /** honeypot: a person never sees it, so anything here is a bot */
  website: z.string().optional(),
});
export type ApplicationFields = z.infer<typeof applicationFieldsSchema>;

/** The keys read from the multipart body; the rest is ignored */
export const APPLICATION_KEYS = [...Object.keys(applicationFieldsSchema.shape), 'cv'] as const;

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
  body: text(5000).min(1, 'Write a note'),
});

const mailSubject = text(200).min(1, 'Fill this in');
const mailBody = text(10_000).min(1, 'Fill this in');
/** Sent as it is: a {{word}} still in it would reach the applicant like that */
const filledIn = (v: string) => !/\{\{|\}\}/.test(v);
const LEFTOVER = 'Replace the {{…}} words before sending';

/** A template: the status it belongs to, or the id of one HR made */
const templateKey = z.union([z.enum(CAREER_APPLICATION_STATUSES), z.string().uuid()]);

export const emailPreviewSchema = z.object({
  subject: mailSubject.refine(filledIn, LEFTOVER),
  body: mailBody.refine(filledIn, LEFTOVER),
});
/** The text fields of the multipart form; its files are checked in careerMailFiles.service.ts */
export const applicationEmailSchema = emailPreviewSchema.extend({
  /** the template it started from, for the log */
  template: opt(templateKey),
});

export const emailDraftQuery = z.object({ template: templateKey.optional() });
export const emailFileParam = z.object({ id: z.string().uuid(), fileId: z.string().uuid() });

const knownWords = (v: string) =>
  [...v.matchAll(CAREER_PLACEHOLDER_RE)].every(([, word]) =>
    (CAREER_PLACEHOLDERS as readonly string[]).includes(word!),
  ) && filledIn(v.replace(CAREER_PLACEHOLDER_RE, ''));
const WORDS = `Use only ${CAREER_PLACEHOLDERS.map((p) => `{{${p}}}`).join(', ')}`;

export const templateKeyParam = z.object({ key: templateKey });
export const emailTemplateSchema = z.object({
  subject: mailSubject.refine(knownWords, WORDS),
  body: mailBody.refine(knownWords, WORDS),
});
/** A template HR makes: the same, with a name of its own */
export const namedTemplateSchema = emailTemplateSchema.extend({
  name: line(80)
    .min(1, 'Fill this in')
    .refine((v) => !isStatusName(v), 'A status email already has this name'),
});
