import { z } from 'zod';
import { SERVICE_STATUSES } from '../db/schema';
import { cursorParam, UUID_RE } from '../lib/cursor';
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

// ───────── Public list: cursor pagination ─────────

/** How many reviews one page of GET /public/reviews has when the website does not say */
export const REVIEW_PAGE_SIZE = 12;

/** created_at as Postgres prints it: 2026-12-15 10:00:00.123456+06 */
const TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d{1,6})?([+-]\d{2}(:?\d{2})?|Z)?$/;

/** Where the list stopped: the last review's sort key (its Mappings order, created time, id) */
export type ReviewCursor = { order: number; createdAt: string; id: string };

export const publicReviewsQuery = z.object({
  /** page size, 1–100; left out: 12 */
  limit: z.coerce.number().int().min(1).max(100).default(REVIEW_PAGE_SIZE),
  /** meta.nextCursor of the page before; left out: the first page */
  cursor: cursorParam<ReviewCursor>(([order, createdAt, id]) =>
    Number.isInteger(order) &&
    typeof createdAt === 'string' &&
    TIMESTAMP_RE.test(createdAt) &&
    typeof id === 'string' &&
    UUID_RE.test(id)
      ? { order: order as number, createdAt, id }
      : null,
  ).optional(),
});
