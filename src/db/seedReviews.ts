import { inArray } from 'drizzle-orm';
import { db } from '../config/db';
import { contentSiteMappings, reviews } from './schema';

/**
 * A few made-up reviews (the repo is public: no real client names), published and on every site.
 * Safe to run again: existing reviews are left as they are. Returns how many were added.
 */
export const SEED_REVIEWS = [
  {
    slug: 'demo-retail-founder',
    name: 'Demo Retail Founder',
    project: 'AI support chatbot',
    quote: 'Clear updates every week, and the chatbot answered most customer questions from day one.',
    rating: 5,
    tone: 'p' as const,
  },
  {
    slug: 'demo-clinic-manager',
    name: 'Demo Clinic Manager',
    project: 'Booking automation',
    quote: 'Delivered on time, and the booking flow saved our front desk hours every day.',
    rating: 5,
    tone: 's' as const,
  },
  {
    slug: 'demo-saas-cto',
    name: 'Demo SaaS CTO',
    project: 'Custom web app',
    quote: 'A complex integration handled with care. Honest advice on what was worth building.',
    rating: 4,
    tone: 't' as const,
  },
];

export async function seedReviews(siteIds: string[]) {
  const added = await db
    .insert(reviews)
    .values(SEED_REVIEWS.map((r) => ({ ...r, status: 'published' as const, publishedAt: new Date() })))
    .onConflictDoNothing()
    .returning({ id: reviews.id, slug: reviews.slug });
  const ids = (
    await db
      .select({ id: reviews.id, slug: reviews.slug })
      .from(reviews)
      .where(
        inArray(
          reviews.slug,
          SEED_REVIEWS.map((r) => r.slug),
        ),
      )
  ).sort(
    (a, b) =>
      SEED_REVIEWS.findIndex((r) => r.slug === a.slug) - SEED_REVIEWS.findIndex((r) => r.slug === b.slug),
  );
  if (siteIds.length && ids.length)
    await db
      .insert(contentSiteMappings)
      .values(
        siteIds.flatMap((siteId) =>
          ids.map((r, i) => ({
            siteId,
            entityType: 'REVIEW' as const,
            entityId: r.id,
            displayOrder: i + 1,
            isFeatured: i === 0,
          })),
        ),
      )
      .onConflictDoNothing();
  return added.length;
}
