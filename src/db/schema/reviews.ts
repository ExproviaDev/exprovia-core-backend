import { sql } from 'drizzle-orm';
import { check, index, pgTable, smallint, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { createdAt, updatedAt } from './_shared';
import { serviceStatus } from './_status';
import { workItems } from './work';

// Client reviews: the homepage carousel and /reviews (exprovia-web-frontend docs/review/README.md).
// A review has no page of its own, so no slug: the website's id is the row id. Which website shows
// a review, in which order and whether it is featured: content_site_mappings, entity REVIEW.
// Plain columns only, no jsonb.

/** How many reviews one website may feature (its home page shows only these) */
export const REVIEW_FEATURED_LIMIT = 6;

export const reviews = pgTable(
  'reviews',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 120 }).notNull(), // as published with permission
    // the project it is about: its Work item (the website shows its headline under the name)
    workId: uuid('work_id').references(() => workItems.id, { onDelete: 'set null' }),
    quote: text('quote').notNull(), // without quotation marks
    rating: smallint('rating').notNull(), // 1..5
    avatarUrl: text('avatar_url'), // https:// (Cloudinary) or /path; null = the initial
    color: varchar('color', { length: 7 }), // #RRGGBB behind the initial; null = by position
    status: serviceStatus('status').notNull().default('draft'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('idx_reviews_updated').on(t.updatedAt),
    index('idx_reviews_status').on(t.status),
    index('idx_reviews_work').on(t.workId), // a Work change finds the reviews that show it
    check('chk_reviews_rating', sql`${t.rating} BETWEEN 1 AND 5`),
    check('chk_reviews_color', sql`${t.color} IS NULL OR ${t.color} ~ '^#[0-9A-F]{6}$'`),
  ],
);
