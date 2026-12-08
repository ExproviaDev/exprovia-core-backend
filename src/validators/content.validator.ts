import { z } from 'zod';
import { seoSchema, slugSchema } from './common.validator';
import { locationPages } from '../db/schema';
import { paginationQuery, searchQuery, sortable } from '../lib/pagination';

// Services: see service.validator.ts (one schema per dashboard tab)

// update schema-তে .default() নেই, আর খালি {} পাঠালে 400
const atLeastOne = (v: object) => Object.keys(v).length > 0;
const atLeastOneMsg = 'Provide at least one field to update';

/* ---------- Locations ---------- */
export const createLocationSchema = z.object({
  serviceId: z.string().uuid(),
  citySlug: slugSchema.max(100),
  cityName: z.string().trim().min(2).max(100),
  countryCode: z
    .string()
    .trim()
    .min(2)
    .max(5)
    .transform((s) => s.toUpperCase()),
  localizedTitle: z.string().trim().min(2).max(255),
  localizedContentHtml: z.string().min(1).max(200_000),
  schemaJson: z.record(z.string(), z.unknown()),
  seoMetadata: seoSchema.nullable().optional(),
});
export const updateLocationSchema = createLocationSchema.partial().refine(atLeastOne, atLeastOneMsg);
export const bulkLocationSchema = z.object({
  mode: z.enum(['skip', 'upsert']).default('skip'), // একই fullSlug থাকলে বাদ দেবে নাকি update করবে
  items: z.array(createLocationSchema).min(1).max(500),
});
export const locationSort = sortable(
  {
    updatedAt: locationPages.updatedAt,
    cityName: locationPages.cityName,
    fullSlug: locationPages.fullSlug,
    countryCode: locationPages.countryCode,
  },
  'updatedAt',
);
export const locationListQuery = paginationQuery.extend({
  q: searchQuery,
  serviceId: z.string().uuid().optional(),
  ...locationSort.schema,
});

// Case studies: see caseStudy.validator.ts (typed rows, no jsonb or HTML)
