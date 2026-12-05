import { z } from 'zod';
import { LEAD_STATUSES, SYNC_STATUSES, leads } from '../db/schema';
import { paginationQuery, searchQuery, sortable } from '../lib/pagination';

// POST /public/leads — what a website's contact form sends
export const createLeadSchema = z.object({
  fullName: z.string().trim().min(2).max(255),
  email: z.string().trim().toLowerCase().email().max(255),
  phone: z
    .string()
    .trim()
    .regex(/^[+0-9 ()-]{6,30}$/, 'Invalid phone number')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  sourcePageUrl: z.string().url().max(2000),
  message: z.string().trim().min(5).max(5000),
  extraFields: z
    .record(z.string().max(60), z.union([z.string().max(1000), z.number(), z.boolean()]))
    .refine((v) => Object.keys(v).length <= 30, 'At most 30 extra fields')
    .optional(),
  website: z.string().max(500).optional(), // honeypot — people never see it, bots fill it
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
