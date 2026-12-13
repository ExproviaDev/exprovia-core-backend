import { sql } from 'drizzle-orm';
import { check, index, pgTable, smallint, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { createdAt, updatedAt } from './_shared';
import { serviceStatus } from './_status';

// Client reviews: the homepage carousel and /reviews (exprovia-web-frontend docs/review/README.md).
// Which website shows a review, in which order and whether it is featured: content_site_mappings,
// entity REVIEW. Plain columns only, no jsonb.

/** p, s or t: the colour behind the initial when there is no photo; null = by position */
export const REVIEW_TONES = ['p', 's', 't'] as const;
export type ReviewTone = (typeof REVIEW_TONES)[number];

export const reviews = pgTable(
  'reviews',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: varchar('slug', { length: 100 }).notNull().unique(), // the website's stable id, "sarah-lee"
    name: varchar('name', { length: 120 }).notNull(), // as published with permission
    project: varchar('project', { length: 150 }), // "AI support chatbot", under the name
    quote: text('quote').notNull(), // without quotation marks
    rating: smallint('rating').notNull(), // 1..5
    avatarUrl: text('avatar_url'), // https:// (Cloudinary) or /path; null = the initial
    tone: varchar('tone', { length: 1 }).$type<ReviewTone>(),
    status: serviceStatus('status').notNull().default('draft'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('idx_reviews_updated').on(t.updatedAt),
    index('idx_reviews_status').on(t.status),
    check('chk_reviews_rating', sql`${t.rating} BETWEEN 1 AND 5`),
    check('chk_reviews_tone', sql`${t.tone} IS NULL OR ${t.tone} IN ('p', 's', 't')`),
  ],
);
