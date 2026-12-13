import { z } from 'zod';
import { SERVICE_STATUSES } from '../db/schema';
import { paginationQuery } from '../lib/pagination';

/*
 * Client reviews (the website's review.schema.ts). One drawer in the dashboard, so one schema
 * for create and a partial one for update. Plain text only: no HTML, no markup.
 */

/** "" and "   " mean "not provided": saved as null */
const blankToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const opt = <T extends z.ZodType>(schema: T) => z.preprocess(blankToNull, schema.nullable().optional());
const text = (max: number) => z.string().trim().min(1, 'Fill this in').max(max, `At most ${max} characters`);

/** The photo or logo: an https:// link (Cloudinary) or a site path; never http:, // or javascript: */
export const AVATAR_RE = /^(\/(?!\/)\S*|https:\/\/\S+)$/;

const fields = {
  name: text(120),
  /** the Work item it is about (its headline shows under the name); null = none */
  workId: opt(z.string().uuid()),
  quote: text(2000),
  rating: z.number().int('Use a whole number of stars').min(1, 'At least 1 star').max(5, 'At most 5 stars'),
  avatarUrl: opt(
    z.string().trim().max(2000).regex(AVATAR_RE, 'Use an https:// link (Cloudinary) or a /path on the site'),
  ),
  /** #RRGGBB behind the initial, saved in capitals; null = by its place in the list */
  color: opt(
    z
      .string()
      .trim()
      .regex(/^#[0-9a-fA-F]{6}$/, 'Pick a colour, or type one like #5B3DF5')
      .transform((v) => v.toUpperCase()),
  ),
};

export const createReviewSchema = z.object(fields);
export const updateReviewSchema = z
  .object(fields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Send at least one field');

export const reviewListQuery = paginationQuery.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(SERVICE_STATUSES).optional(),
});
