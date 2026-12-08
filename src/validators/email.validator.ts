import { z } from 'zod';
import { LEAD_STATUSES, RECIPIENT_STATUSES, SYNC_STATUSES } from '../db/schema';
import { paginationQuery, searchQuery } from '../lib/pagination';
import { PLACEHOLDER_RE, PLACEHOLDERS } from '../services/emailTemplate.service';

/** "" counts as empty */
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

/** Only the words in PLACEHOLDERS; a typo like {{fristName}} would go out as an empty gap */
const knownWords = (v: string | null) =>
  [...(v ?? '').matchAll(PLACEHOLDER_RE)].every((m) => (PLACEHOLDERS as readonly string[]).includes(m[1]!));
const wordsMessage = `Only these can go in {{ }}: ${PLACEHOLDERS.join(', ')}`;

export const templateSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    subject: z.string().trim().min(1).max(200).refine(knownWords, wordsMessage),
    preheader: optional(200).refine(knownWords, wordsMessage),
    heading: z.string().trim().min(1).max(200).refine(knownWords, wordsMessage),
    body: z.string().trim().min(1).max(10_000).refine(knownWords, wordsMessage),
    ctaLabel: optional(60),
    // https only: a javascript: or http: link in a marketing email is a phishing look
    ctaHref: optional(2000).refine((v) => !v || /^https:\/\/[^\s]+$/i.test(v), 'Use a full https:// link'),
    footerAddress: z.string().trim().min(5).max(500),
  })
  .superRefine((v, ctx) => {
    if (v.ctaLabel && !v.ctaHref)
      ctx.addIssue({ code: 'custom', path: ['ctaHref'], message: 'Add the link' });
    if (v.ctaHref && !v.ctaLabel)
      ctx.addIssue({ code: 'custom', path: ['ctaLabel'], message: 'Add the button text' });
  });

export const testEmailSchema = z.object({ to: z.string().trim().toLowerCase().email().max(255) });

/** The lead list filters, without paging */
export const leadFilterSchema = z
  .object({
    siteId: z.string().uuid().optional(),
    status: z.enum(LEAD_STATUSES).optional(),
    syncStatus: z.enum(SYNC_STATUSES).optional(),
    canEmail: z.enum(['yes', 'no']).optional(), // the campaign only takes "yes" people anyway
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    q: searchQuery,
  })
  .strict();

/** Who gets it: the ticked rows, or everyone in the filtered list */
export const audienceSchema = z
  .object({
    leadIds: z.array(z.string().uuid()).min(1).max(5000).optional(),
    filter: leadFilterSchema.optional(),
  })
  .refine((v) => Boolean(v.leadIds) !== Boolean(v.filter), {
    message: 'Send either leadIds or filter',
    path: ['leadIds'],
  });

export const createCampaignSchema = z
  .object({
    templateId: z.string().uuid(),
    name: z.string().trim().min(1).max(120).optional(),
    leadIds: z.array(z.string().uuid()).min(1).max(5000).optional(),
    filter: leadFilterSchema.optional(),
  })
  .refine((v) => Boolean(v.leadIds) !== Boolean(v.filter), {
    message: 'Send either leadIds or filter',
    path: ['leadIds'],
  });

export const recipientListQuery = paginationQuery.extend({
  status: z.enum(RECIPIENT_STATUSES).optional(),
  q: searchQuery,
});

export const recipientParam = z.object({ id: z.string().uuid(), rid: z.string().uuid() });
