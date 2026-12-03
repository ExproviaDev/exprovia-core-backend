import { z } from 'zod';
import { seoSchema, slugSchema } from './common.validator';
import { SECTION_TYPES, caseStudies, locationPages } from '../db/schema';
import { paginationQuery, searchQuery, sortable } from '../lib/pagination';

/* ---------- Services ---------- */
// update schema-তে .default() নেই, আর খালি {} পাঠালে 400
const atLeastOne = (v: object) => Object.keys(v).length > 0;
const atLeastOneMsg = 'Provide at least one field to update';

export const createServiceSchema = z.object({
  slug: slugSchema,
  title: z.string().trim().min(2).max(255),
  shortDescription: z.string().trim().min(10).max(500),
  fullContentHtml: z.string().min(1).max(200_000),
  iconName: z.string().trim().max(100).nullable().optional(),
  seoMetadata: seoSchema,
});
export const updateServiceSchema = createServiceSchema.partial().refine(atLeastOne, atLeastOneMsg);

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

export const caseStudySort = sortable(
  {
    updatedAt: caseStudies.updatedAt,
    createdAt: caseStudies.createdAt,
    title: caseStudies.title,
    clientName: caseStudies.clientName,
  },
  'updatedAt',
);
export const caseStudyListQuery = paginationQuery.extend({ q: searchQuery, ...caseStudySort.schema });

/* ---------- Case studies ---------- */
const caseStudyFields = {
  slug: slugSchema,
  clientName: z.string().trim().min(1).max(255),
  title: z.string().trim().min(2).max(255),
  summary: z.string().trim().min(10).max(1000),
  fullContentHtml: z.string().max(200_000),
  // ogImage-এর মতোই শুধু http/https — "javascript:" বা "data:" website-এর <img>-এ বসলে XSS হতে পারে
  coverImage: z
    .string()
    .url()
    .refine((v) => /^https?:\/\//i.test(v), 'Image URL must start with http:// or https://')
    .nullable(),
  metrics: z
    .array(z.object({ label: z.string().trim().min(1).max(80), value: z.string().trim().min(1).max(40) }))
    .max(12),
  seoMetadata: seoSchema.nullable(),
};
export const createCaseStudySchema = z.object({
  ...caseStudyFields,
  fullContentHtml: caseStudyFields.fullContentHtml.default(''),
  coverImage: caseStudyFields.coverImage.optional(),
  metrics: caseStudyFields.metrics.default([]),
  seoMetadata: caseStudyFields.seoMetadata.optional(),
});
export const updateCaseStudySchema = z.object(caseStudyFields).partial().refine(atLeastOne, atLeastOneMsg);

/* ---------- Sections ---------- */
export const megaMenuSchema = z
  .array(
    z.object({
      title: z.string().trim().min(1).max(80),
      items: z
        .array(
          z.object({
            label: z.string().trim().min(1).max(80),
            slug: z.string().trim().startsWith('/').max(300),
          }),
        )
        .max(50),
    }),
  )
  .max(12);

export const upsertSectionSchema = z
  .object({
    sectionType: z.enum(SECTION_TYPES),
    sectionKey: z
      .string()
      .trim()
      .regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,99}$/, 'Use letters, numbers, _ or -'),
    content: z.union([z.record(z.string(), z.unknown()), z.array(z.unknown())]),
    displayOrder: z.number().int().min(0).default(0),
    isActive: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    if (v.sectionType === 'NAVIGATION' && v.sectionKey === 'megaMenu') {
      const res = megaMenuSchema.safeParse(v.content);
      if (!res.success) {
        for (const i of res.error.issues) {
          ctx.addIssue({ code: 'custom', path: ['content', ...i.path], message: i.message });
        }
      }
    }
  });
// খালি {} → 400 (নাহলে drizzle .set({}) → 500)। megaMenu-র shape route-এ দেখা হয়, কারণ type/key row-এ থাকে
export const updateSectionSchema = z
  .object({
    content: z.union([z.record(z.string(), z.unknown()), z.array(z.unknown())]).optional(),
    displayOrder: z.number().int().min(0).optional(),
    isActive: z.boolean().optional(),
  })
  .refine(atLeastOne, atLeastOneMsg);
