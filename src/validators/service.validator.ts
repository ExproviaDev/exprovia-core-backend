import { z } from 'zod';
import { lucideIcon, slugSchema } from './common.validator';
import {
  CARD_SECTIONS,
  CHAT_SENDERS,
  EXTRA_SECTION_AFTER,
  MEDIA_TYPES,
  SECTION_BACKGROUNDS,
  SECTION_KEYS,
  SERVICE_STATUSES,
  services,
} from '../db/schema';
import { cursorParam, UUID_RE } from '../lib/cursor';
import { paginationQuery, searchQuery, sortable } from '../lib/pagination';

/*
 * One schema per dashboard tab. The list tabs take the same shape as the website's
 * servicePage.schema.ts (frontend), so the dashboard, the API and the website agree.
 * Admin never writes JSON or HTML: every value here is a plain input field.
 */

// ───────── Primitives ─────────

/** "" and "   " mean "not provided": saved as null */
const blankToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
/** An optional field: missing = leave as it is, null or "" = clear it */
const opt = <T extends z.ZodType>(schema: T) => z.preprocess(blankToNull, schema.nullable().optional());

const text = (max: number) => z.string().trim().min(1).max(max);
const longText = text(5000);
const strList = (maxLen: number, maxItems: number) => z.array(text(maxLen)).max(maxItems).default([]);

/** Same rule as the website: #anchor, /path or https:// URL */
export const HREF_RE = /^(#[A-Za-z][\w-]*|\/(?!\/)\S*|https:\/\/\S+)$/;
const href = z.string().trim().max(500).regex(HREF_RE, 'Use #anchor, /path or an https:// link');
const link = z.object({ label: text(100), href });
const httpsUrl = z
  .string()
  .trim()
  .max(2000)
  .regex(/^https:\/\/\S+$/, 'Use an https:// link');
const icon = lucideIcon;
/** "#5B3DF5": stored in capitals, so the same color is always the same text */
const hexColor = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Use a color like #5B3DF5')
  .transform((v) => v.toUpperCase());
/** Anchor ids and chat scenario ids: "compliance", "order-status" */
const anchorId = z
  .string()
  .trim()
  .max(100)
  .regex(/^[a-z][a-z0-9-]*$/, 'Use lowercase letters, numbers and hyphens, starting with a letter');

const atLeastOne = (v: object) => Object.keys(v).length > 0;
const atLeastOneMsg = 'Provide at least one field to update';

/** Fields that only make sense together (a link label and its href): both set or both empty */
const PAIRS = [
  ['heroPrimaryLabel', 'heroPrimaryHref'],
  ['heroSecondaryLabel', 'heroSecondaryHref'],
  ['heroMediaType', 'heroMediaUrl'],
  ['proofLinkLabel', 'proofLinkHref'],
] as const;
function checkPairs(v: Record<string, unknown>, ctx: z.RefinementCtx) {
  for (const [a, b] of PAIRS) {
    if (!(a in v) && !(b in v)) continue;
    if ((v[a] ?? null) === null ? (v[b] ?? null) !== null : (v[b] ?? null) === null) {
      ctx.addIssue({
        code: 'custom',
        path: [v[a] == null ? a : b],
        message: `Fill both ${a} and ${b}, or neither`,
      });
    }
  }
}

// ───────── Categories ─────────

const categoryFields = {
  slug: slugSchema.max(100),
  name: text(255),
  tagline: text(255),
  description: longText,
  cardDescription: longText,
  tags: strList(60, 8),
  icon,
  color: hexColor,
  imageUrl: httpsUrl,
  status: z.enum(SERVICE_STATUSES),
};
export const createCategorySchema = z.object({
  ...categoryFields,
  status: categoryFields.status.default('draft'),
});
export const updateCategorySchema = z
  .object(categoryFields)
  .partial()
  .extend({ tags: z.array(text(60)).max(8).optional() })
  .refine(atLeastOne, atLeastOneMsg);
/**
 * PUT /admin/service-categories/:id/overview — the category page's whole Overview at once: the lists replace
 * the stored ones, in the order sent. Without a title the page shows no Overview, so anything else needs one.
 */
const overviewItem = z.object({ title: text(150), text: text(1000) });
export const categoryOverviewSchema = z
  .object({
    title: z.preprocess(blankToNull, text(255).nullable().default(null)),
    accent: z.preprocess(blankToNull, text(255).nullable().default(null)),
    intro: z.array(text(2000)).max(6).default([]),
    fit: z.array(text(255)).max(10).default([]),
    benefits: z.array(overviewItem).max(8).default([]),
    steps: z.array(overviewItem).max(8).default([]),
  })
  .superRefine((v, ctx) => {
    const more = v.accent || v.intro.length || v.fit.length || v.benefits.length || v.steps.length;
    if (more && !v.title)
      ctx.addIssue({
        code: 'custom',
        path: ['title'],
        message: 'Give the Overview a title: without one the page does not show it',
      });
  });
export type CategoryOverviewInput = z.output<typeof categoryOverviewSchema>;

export const reorderIdsSchema = z.object({
  ids: z
    .array(z.string().uuid())
    .min(1)
    .max(200)
    .refine((ids) => new Set(ids).size === ids.length, 'Each id only once'),
});

// PUT /admin/services/:id/sites and /admin/service-categories/:id/sites — the whole list of sites
export const siteIdsSchema = z.object({
  siteIds: z
    .array(z.string().uuid())
    .max(200)
    .refine((ids) => new Set(ids).size === ids.length, 'Each site only once'),
});

// ───────── Service: main fields (PATCH /admin/services/:id) ─────────

const serviceFields = {
  slug: slugSchema,
  title: text(255),
  shortDescription: z.string().trim().min(10).max(500),
  iconName: opt(icon),
  categoryId: z.string().uuid(),
  categoryPosition: z.number().int().min(0),
  cardPoints: z.array(text(100)).max(6),

  metaTitle: text(255),
  metaDescription: text(320),
  ogImage: opt(httpsUrl),
  keywords: z.array(text(60)).max(30),

  ctaLabel: text(100),
  ctaHref: href,

  heroEyebrow: opt(text(255)),
  heroHeading: text(255),
  heroIntro: longText,
  heroPrimaryLabel: opt(text(100)),
  heroPrimaryHref: opt(href),
  heroSecondaryLabel: opt(text(100)),
  heroSecondaryHref: opt(href),
  heroHighlights: z.array(text(255)).max(10),
  heroMediaType: opt(z.enum(MEDIA_TYPES)),
  heroMediaUrl: opt(httpsUrl),
  heroMediaAlt: opt(text(255)),
  heroMediaPoster: opt(httpsUrl),

  proofEnabled: z.boolean(),
  proofEyebrow: opt(text(255)),
  proofHeading: opt(text(255)),
  proofDescription: opt(longText),
  proofPoints: z.array(text(255)).max(10),
  proofLinkLabel: opt(text(100)),
  proofLinkHref: opt(href),
  /** the case study the panel shows; its parts fill whatever is empty above (null = none) */
  proofCaseStudyId: opt(z.string().uuid()),
};

/** New service: the card and the category are enough. The route fills hero, SEO and CTA from them. */
export const createServiceSchema = z
  .object(serviceFields)
  .partial()
  .required({ slug: true, title: true, shortDescription: true, categoryId: true })
  .superRefine(checkPairs);
export const updateServiceSchema = z
  .object(serviceFields)
  .partial()
  .refine(atLeastOne, atLeastOneMsg)
  .superRefine(checkPairs);

const serviceSort = sortable(
  {
    updatedAt: services.updatedAt,
    createdAt: services.createdAt,
    title: services.title,
    slug: services.slug,
  },
  'updatedAt',
);
export { serviceSort };
export const serviceListQuery = paginationQuery.extend({
  q: searchQuery,
  categoryId: z.string().uuid().optional(),
  status: z.enum(SERVICE_STATUSES).optional(),
  ...serviceSort.schema,
});

// ───────── Section headings (PUT /admin/services/:id/sections/:key) ─────────

export const sectionParam = z.object({ id: z.string().uuid(), key: z.enum(SECTION_KEYS) });
export const sectionSchema = z.object({
  enabled: z.boolean().default(true),
  eyebrow: opt(text(255)),
  heading: opt(text(255)),
  intro: opt(longText),
  navLabel: opt(text(100)),
  /** architecture, integrations, engagements */
  note: opt(longText),
  /** problems: column labels */
  labels: opt(z.object({ before: text(100), after: text(100) })),
  /** integrations: "Don't see your tool?" */
  custom: opt(z.object({ heading: text(255), description: opt(longText), link })),
});

// ───────── List tabs: the whole list each time, position = order in the list ─────────

const items = <T extends z.ZodType>(item: T, max: number) => z.object({ items: z.array(item).max(max) });

export const factsSchema = items(z.object({ value: text(50), label: text(255) }), 8);

export const problemsSchema = items(z.object({ before: longText, after: longText }), 20);

export const cardParam = z.object({ id: z.string().uuid(), section: z.enum(CARD_SECTIONS) });
export const cardsSchema = items(
  z.object({
    icon,
    title: text(255),
    description: longText,
    /** use_cases only */
    examples: strList(100, 12),
  }),
  24,
);

export const stagesSchema = items(
  z.object({ label: text(100), title: text(255), items: strList(255, 12) }),
  12,
);

export const integrationsSchema = items(
  z.object({
    title: text(255),
    icon,
    description: opt(longText),
    items: z
      .array(
        z.object({
          name: text(100),
          /** file name in the website's public/icons, without .svg */
          logo: opt(
            z
              .string()
              .trim()
              .max(100)
              .regex(/^[a-z0-9-]+$/, 'Use the icon file name: lowercase letters, numbers and hyphens'),
          ),
          icon: opt(icon),
        }),
      )
      .max(40)
      .default([]),
  }),
  12,
);

const week = z.number().int().min(1).max(104);
export const processStepsSchema = items(
  z.object({
    title: text(255),
    icon,
    timing: text(50),
    /** first and last week; leave out for ongoing work */
    weeks: opt(z.tuple([week, week]).refine(([a, b]) => a <= b, 'Start week must not be after the end week')),
    description: longText,
    deliverables: strList(255, 12),
  }),
  12,
);

export const plansSchema = items(
  z.object({
    name: text(255),
    badge: opt(text(50)),
    price: text(100),
    timing: opt(text(100)),
    description: opt(longText),
    includes: strList(255, 15),
    cta: opt(link),
    featured: z.boolean().default(false),
  }),
  6,
).refine((v) => v.items.filter((p) => p.featured).length <= 1, {
  message: 'Only one plan can be featured',
  path: ['items'],
});

export const faqsSchema = items(z.object({ question: text(500), answer: longText }), 40);

export const chatScenariosSchema = items(
  z.object({
    id: anchorId.max(50),
    label: text(100),
    outcome: longText,
    messages: z
      .array(
        z.object({
          from: z.enum(CHAT_SENDERS),
          text: longText,
          chips: strList(100, 8),
          card: opt(z.object({ label: text(100), title: text(255), meta: text(255) })),
        }),
      )
      .max(30)
      .default([]),
  }),
  8,
).refine((v) => new Set(v.items.map((s) => s.id)).size === v.items.length, {
  message: 'Each scenario needs its own id',
  path: ['items'],
});

/** Anchor ids the built-in sections use; an extra section may not take one */
export const RESERVED_SECTION_IDS = [
  'main',
  'overview',
  'use-cases',
  'features',
  'how-it-works',
  'integrations',
  'process',
  'pricing',
  'security',
  'faq',
];
const extraBase = {
  id: anchorId.refine((id) => !RESERVED_SECTION_IDS.includes(id), 'This id is used by a built-in section'),
  after: z.enum(EXTRA_SECTION_AFTER).default('trust'),
  background: z.enum(SECTION_BACKGROUNDS).default('plain'),
  eyebrow: opt(text(255)),
  heading: text(255),
  intro: opt(longText),
  navLabel: opt(text(100)),
};
export const extraSectionSchema = z.discriminatedUnion('type', [
  z.object({
    ...extraBase,
    type: z.literal('cards'),
    items: z
      .array(z.object({ icon: opt(icon), title: text(255), description: longText, tags: strList(60, 8) }))
      .max(24),
  }),
  z.object({ ...extraBase, type: z.literal('checklist'), items: z.array(text(500)).max(30) }),
  z.object({
    ...extraBase,
    type: z.literal('stats'),
    items: z.array(z.object({ value: text(50), label: text(255) })).max(12),
  }),
  z.object({
    ...extraBase,
    type: z.literal('comparison'),
    labels: opt(z.object({ before: text(100), after: text(100) })),
    items: z.array(z.object({ before: longText, after: longText })).max(20),
  }),
  z.object({ ...extraBase, type: z.literal('text'), items: z.array(longText).max(20) }),
  z.object({ ...extraBase, type: z.literal('cta'), items: strList(255, 10), link }),
]);
export const extraSectionsSchema = items(extraSectionSchema, 12).refine(
  (v) => new Set(v.items.map((s) => s.id)).size === v.items.length,
  { message: 'Each extra section needs its own id', path: ['items'] },
);

// ───────── Public lists: cursor pagination ─────────

const PG_INT = 2_147_483_647;
const isInt = (v: unknown): v is number => Number.isInteger(v) && Math.abs(v as number) <= PG_INT;
/** A page of a public list when the website sends no ?limit= */
export const PAGE_SIZE = 12;
const pageLimit = z.coerce.number().int().min(1).max(100).default(PAGE_SIZE);

/** Where the category list stopped: the last category's sort key (its Mappings order, position, slug) */
export type CategoryCursor = { order: number; position: number; slug: string };
const categoryCursor = cursorParam<CategoryCursor>(([order, position, slug]) =>
  isInt(order) &&
  isInt(position) &&
  typeof slug === 'string' &&
  slug.length <= 100 &&
  slugSchema.safeParse(slug).success
    ? { order, position, slug }
    : null,
);

/**
 * Where a category's service list stopped: the last service's sort key on this site (its Mappings order,
 * then its position in the category, title, id)
 */
export type ServiceCursor = { order: number; position: number; title: string; id: string };
const serviceCursor = cursorParam<ServiceCursor>(([order, position, title, id]) =>
  isInt(order) &&
  isInt(position) &&
  typeof title === 'string' &&
  title.length <= 255 &&
  typeof id === 'string' &&
  UUID_RE.test(id)
    ? { order, position, title, id }
    : null,
);

/** GET /public/service-categories: ?featured=, a page at a time (12 unless ?limit=) */
export const categoryListQuery = z.object({
  /** true: only the featured main services (the home page) */
  featured: z.enum(['true', 'false']).optional(),
  limit: pageLimit,
  cursor: categoryCursor.optional(),
});

/** GET /public/service-categories/:slug: the first page of its services (12 unless ?limit=) */
export const categoryPageQuery = z.object({ limit: pageLimit });

/** GET /public/service-categories/:slug/services: one page of its services, 12 unless ?limit= */
export const categoryServicesQuery = z.object({
  limit: pageLimit,
  cursor: serviceCursor.optional(),
});
