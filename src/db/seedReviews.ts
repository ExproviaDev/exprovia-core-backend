import { inArray } from 'drizzle-orm';
import { db } from '../config/db';
import { contentSiteMappings, reviews } from './schema';

/**
 * A few made-up reviews (the repo is public: no real client names), published and on every site.
 * A review has no slug, so the name tells them apart. Safe to run again: existing ones stay as they
 * are. Returns how many were added.
 */
export const SEED_REVIEWS = [
  {
    name: 'Demo Retail Founder',
    quote: 'Clear updates every week, and the chatbot answered most customer questions from day one.',
    rating: 5,
    color: '#5B3DF5',
  },
  {
    name: 'Demo Clinic Manager',
    quote: 'Delivered on time, and the booking flow saved our front desk hours every day.',
    rating: 5,
    color: '#E85F2A',
  },
  {
    name: 'Demo SaaS CTO',
    quote: 'A complex integration handled with care. Honest advice on what was worth building.',
    rating: 4,
    color: null,
  },
];

export async function seedReviews(siteIds: string[]) {
  const names = SEED_REVIEWS.map((r) => r.name);
  const have = new Set(
    (await db.select({ name: reviews.name }).from(reviews).where(inArray(reviews.name, names))).map(
      (r) => r.name,
    ),
  );
  const missing = SEED_REVIEWS.filter((r) => !have.has(r.name));
  if (missing.length)
    await db
      .insert(reviews)
      .values(missing.map((r) => ({ ...r, status: 'published' as const, publishedAt: new Date() })));

  const rows = await db
    .select({ id: reviews.id, name: reviews.name })
    .from(reviews)
    .where(inArray(reviews.name, names));
  const ordered = names.map((n) => rows.find((r) => r.name === n)).filter((r) => r !== undefined);
  if (siteIds.length && ordered.length)
    await db
      .insert(contentSiteMappings)
      .values(
        siteIds.flatMap((siteId) =>
          ordered.map((r, i) => ({
            siteId,
            entityType: 'REVIEW' as const,
            entityId: r.id,
            displayOrder: i + 1,
            isFeatured: i === 0,
          })),
        ),
      )
      .onConflictDoNothing();
  return missing.length;
}
