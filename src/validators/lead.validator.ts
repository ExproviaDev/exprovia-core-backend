import { z } from 'zod';
import { LEAD_STATUSES, SYNC_STATUSES, leads } from '../db/schema';
import { paginationQuery, searchQuery, sortable } from '../lib/pagination';

/** An optional text box: "" counts as empty */
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || undefined);

// POST /public/leads — what a website's contact form sends
export const createLeadSchema = z.object({
  fullName: z.string().trim().min(2).max(255),
  // "" counts as empty; the route refuses an empty one where the website's form requires it
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email()
    .max(255)
    .optional()
    .or(
      z
        .string()
        .trim()
        .length(0)
        .transform(() => undefined),
    ),
  phone: z
    .string()
    .trim()
    .regex(/^[+0-9 ()-]{6,30}$/, 'Invalid phone number')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  sourcePageUrl: z.string().url().max(2000),
  message: z.string().trim().min(5).max(5000),
  company: optText(255),
  serviceInterest: optText(255),
  goal: optText(5000),
  budget: optText(255),
  projectType: optText(100),
  // the "send me offers and updates" box; unticked or missing = no promotional email
  marketingConsent: z.boolean().optional(),
  utmSource: optText(255),
  utmMedium: optText(255),
  utmCampaign: optText(255),
  referrer: optText(2000),
  extraFields: z
    .record(z.string().max(60), z.union([z.string().max(1000), z.number(), z.boolean()]))
    .refine((v) => Object.keys(v).length <= 30, 'At most 30 extra fields')
    .optional(),
  website: z.string().max(500).optional(), // honeypot — people never see it, bots fill it
});

/** A list of choices the admin types, each once */
const choices = (what: string) =>
  z
    .array(z.string().trim().min(1).max(100))
    .max(20)
    .refine((items) => new Set(items.map((item) => item.toLowerCase())).size === items.length, {
      message: `${what} must be unique`,
    });

export const leadFormSettingsSchema = z.object({
  serviceCategoryIds: z
    .array(z.string().uuid())
    .max(100)
    .refine((items) => new Set(items).size === items.length, {
      message: 'Main services must be unique',
    }),
  budgetOptions: choices('Budget options').refine(
    (items) => items.every((item) => item.toLowerCase() !== 'not sure yet'),
    { message: 'Not sure yet is always included automatically' },
  ),
  // not sent = stays as it is
  projectTypes: choices('Project types').optional(),
  emailRequired: z.boolean().optional(),
});

// sortBy: createdAt (default, indexed) | fullName | status
export const leadSort = sortable(
  { createdAt: leads.createdAt, fullName: leads.fullName, status: leads.status },
  'createdAt',
);

export const leadListQuery = paginationQuery
  .extend({
    siteId: z.string().uuid().optional(),
    status: z.enum(LEAD_STATUSES).optional(),
    // "yes": ticked the box and not unsubscribed, so a promotional email can go out
    canEmail: z.enum(['yes', 'no']).optional(),
    syncStatus: z.enum(SYNC_STATUSES).optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    q: searchQuery,
    ...leadSort.schema,
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, {
    message: '"from" must be before "to"',
    path: ['from'],
  });

export const updateLeadSchema = z.object({ status: z.enum(LEAD_STATUSES) });
