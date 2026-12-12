import { z } from 'zod';
import { SERVICE_STATUSES, SOLUTION_SECTION_KEYS, SOLUTION_STAT_BLOCKS, solutions } from '../db/schema';
import { paginationQuery, searchQuery, sortable } from '../lib/pagination';
import { lucideIcon } from './common.validator';
import { HREF_RE } from './service.validator';

/*
 * Solutions: one schema per dashboard tab. The shapes follow the website's solutionPage.schema.ts
 * (exprovia-web-frontend). Admin never writes JSON or HTML: every value is a plain input field.
 */

// ───────── Primitives ─────────

/** "" and "   " mean "not provided": saved as null */
const blankToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
/** An optional field: missing = leave as it is, null or "" = clear it */
const opt = <T extends z.ZodType>(schema: T) => z.preprocess(blankToNull, schema.nullable().optional());

const text = (max: number) => z.string().trim().min(1).max(max);
const longText = text(5000);
const strList = (maxLen: number, maxItems: number) => z.array(text(maxLen)).max(maxItems);

/** Ids and anchors: "industry", "ecommerce-retail" */
// Starts with a letter, single hyphens only: inside the public slugSchema, so every saved slug opens
const SLUG_RE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const slugMsg = 'Use lowercase letters, numbers and single hyphens, starting with a letter';
const slug = (max: number) => z.string().trim().min(2).max(max).regex(SLUG_RE, slugMsg);

/** Same rule as the website's hrefSchema: /path, #anchor or https:// (no javascript:, no //host) */
const href = z.string().trim().max(500).regex(HREF_RE, 'Use #anchor, /path or an https:// link');

/** Old icon kind: a Cloudinary SVG link. New icons are Lucide names (icon); the website uses iconUrl only while icon is empty. */
export const CLOUDINARY_SVG_RE = /^https:\/\/res\.cloudinary\.com\/[^\s?#]+\.svg$/;
export const cloudinarySvgUrl = z
  .string()
  .trim()
  .max(2000)
  .regex(CLOUDINARY_SVG_RE, 'Use a Cloudinary SVG link: https://res.cloudinary.com/….svg');

/** #RRGGBB, saved in capitals */
const color = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #5B3DF5')
  .transform((v) => v.toUpperCase());
const uuid = z.string().uuid();
const uniqueIds = (max: number, what: string) =>
  z
    .array(uuid)
    .max(max)
    .refine((ids) => new Set(ids).size === ids.length, `Each ${what} only once`);

const atLeastOne = (v: object) => Object.keys(v).length > 0;
const atLeastOneMsg = 'Provide at least one field to update';

// ───────── Groups ─────────

const groupFields = {
  slug: slug(100),
  anchor: opt(slug(100)),
  label: text(100),
  title: text(255),
  intro: longText,
  icon: opt(lucideIcon),
  iconUrl: opt(cloudinarySvgUrl),
  color: opt(color),
  statLabel: opt(text(100)),
  badge: opt(text(100)),
};
export const createGroupSchema = z.object(groupFields);
export const updateGroupSchema = z.object(groupFields).partial().refine(atLeastOne, atLeastOneMsg);

// ───────── Solutions: main fields ─────────

/** label and href of the CTA button: both filled or both empty */
function checkCta(v: { ctaLabel?: string | null; ctaHref?: string | null }, ctx: z.RefinementCtx) {
  if (!('ctaLabel' in v) && !('ctaHref' in v)) return;
  if (((v.ctaLabel ?? null) === null) !== ((v.ctaHref ?? null) === null))
    ctx.addIssue({
      code: 'custom',
      path: [v.ctaLabel == null ? 'ctaLabel' : 'ctaHref'],
      message: 'Fill both the button label and its link, or neither',
    });
}

/** A picture link for a home card (like a main service's imageUrl) */
const imageUrl = z
  .string()
  .trim()
  .max(2000)
  .regex(/^https:\/\/\S+$/, 'Add the picture as an https:// link');

const solutionFields = {
  // "menu" is taken by GET /public/solutions/menu
  slug: slug(255).refine((v) => v !== 'menu', '"menu" is reserved, pick another slug'),
  groupId: uuid,
  name: text(255),
  summary: longText,
  icon: opt(lucideIcon),
  iconUrl: opt(cloudinarySvgUrl),
  imageUrl: opt(imageUrl),
  color: opt(color),

  seoTitle: opt(text(255)),
  seoDescription: opt(text(320)),

  heroEyebrow: opt(text(255)),
  heroHeading: text(255),
  heroIntro: longText,
  heroHighlights: strList(255, 6),

  useDefaultProcess: z.boolean(),
  resultsNote: opt(longText),

  ctaHeading: text(255),
  ctaText: longText,
  ctaLabel: opt(text(100)),
  ctaHref: opt(href),
  ctaHighlights: strList(255, 6),
};

export const createSolutionSchema = z
  .object(solutionFields)
  .partial()
  .required({
    slug: true,
    groupId: true,
    name: true,
    summary: true,
    heroHeading: true,
    heroIntro: true,
    ctaHeading: true,
    ctaText: true,
  })
  .superRefine(checkCta);
export const updateSolutionSchema = z
  .object(solutionFields)
  .partial()
  .refine(atLeastOne, atLeastOneMsg)
  .superRefine(checkCta);

const solutionSort = sortable(
  {
    position: solutions.groupPosition,
    updatedAt: solutions.updatedAt,
    name: solutions.name,
    slug: solutions.slug,
  },
  'position',
);
export { solutionSort };
export const solutionListQuery = paginationQuery.extend({
  limit: z.coerce.number().int().min(1).max(200).default(100),
  q: searchQuery,
  groupId: uuid.optional(),
  status: z.enum(SERVICE_STATUSES).optional(),
  ...solutionSort.schema,
  sortOrder: z.enum(['asc', 'desc']).default('asc'),
});

// ───────── Tabs ─────────

export const solutionSectionParam = z.object({ id: uuid, key: z.enum(SOLUTION_SECTION_KEYS) });
export const solutionSectionSchema = z.object({
  eyebrow: opt(text(100)),
  heading: opt(text(255)),
  intro: opt(longText),
});

const items = <T extends z.ZodType>(item: T, max: number) => z.object({ items: z.array(item).max(max) });

export const STAT_LIMITS = { hero: 4, results: 6 } as const;
export const statParam = z.object({ id: uuid, block: z.enum(SOLUTION_STAT_BLOCKS) });
const stat = z.object({ value: text(50), label: text(255) });
/** hero: at most 4, results: at most 6 (the route checks the block) */
export const statsSchema = items(stat, STAT_LIMITS.results);

export const challengesSchema = items(z.object({ title: text(255), description: longText }), 9);
export const capabilitiesSchema = items(
  z.object({
    icon: opt(lucideIcon),
    iconUrl: opt(cloudinarySvgUrl),
    title: text(255),
    description: longText,
  }),
  12,
);
const step = z.object({ title: text(255), description: longText, duration: opt(text(50)) });
export const solutionStepsSchema = items(step, 8);
export const solutionFaqsSchema = items(z.object({ question: text(500), answer: longText }), 20);

export const solutionServicesSchema = z.object({ serviceIds: uniqueIds(30, 'service') });
export const relatedSchema = z.object({ solutionIds: uniqueIds(3, 'solution') });

export const defaultProcessSchema = z.object({
  eyebrow: opt(text(100)),
  heading: opt(text(255)),
  intro: opt(longText),
  steps: z.array(step).max(8),
});
