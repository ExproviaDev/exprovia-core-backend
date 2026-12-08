import { z } from 'zod';
import { INSIGHT_BLOCK_TYPES, SERVICE_STATUSES } from '../db/schema';
import { paginationQuery } from '../lib/pagination';
import { HREF_RE } from './service.validator';

/*
 * Insights (blog): one schema per dashboard tab. Admin never writes JSON or HTML: the body is a list of
 * typed blocks, and running text may only hold **bold** and [text](link) (see inlineText).
 */

// ───────── Primitives ─────────

/** "" and "   " mean "not provided": saved as null */
const blankToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
/** An optional field: missing = leave as it is, null or "" = clear it */
const opt = <T extends z.ZodType>(schema: T) => z.preprocess(blankToNull, schema.nullable().optional());

const text = (max: number) => z.string().trim().min(1, 'Fill this in').max(max, `At most ${max} characters`);

/** Slugs and anchors: "ai-agent-development-process" */
const SLUG_RE = /^[a-z][a-z0-9-]*$/;
const slugMsg = 'Use lowercase letters, numbers and hyphens, starting with a letter';
const slug = (max: number) => z.string().trim().min(2).max(max).regex(SLUG_RE, slugMsg);

/** Same rule as the website's hrefSchema: /path, #anchor or https:// (no javascript:, no //host) */
const href = z.string().trim().max(500).regex(HREF_RE, 'Use #anchor, /path or an https:// link');

/** A Cloudinary picture: cover, body images */
export const CLOUDINARY_IMAGE_RE = /^https:\/\/res\.cloudinary\.com\/[^\s?#]+\.(webp|png|jpe?g|svg)$/i;
const cloudinaryImage = z
  .string()
  .trim()
  .max(2000)
  .regex(CLOUDINARY_IMAGE_RE, 'Use a Cloudinary picture link: https://res.cloudinary.com/….webp');

/** #RRGGBB, saved in capitals (like main services and solutions) */
const color = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #5B3DF5')
  .transform((v) => v.toUpperCase());

/** [text](link) with any link; the link is checked on its own */
const LINK_RE = /\[([^\]\n]*)\]\(([^)\n]*)\)/g;

/**
 * Running text (paragraph, list item, callout, table cell, FAQ answer): plain text with only
 * **bold** and [text](/path | #anchor | https://…). No HTML tag, no other link.
 */
export function inlineIssue(v: string): string | null {
  if (/<\/?[a-z!][^>]*>/i.test(v)) return 'HTML is not allowed. Use the B and Link buttons.';
  for (const [, label, url] of v.matchAll(LINK_RE)) {
    if (!label?.trim()) return 'A link needs some text to click';
    if (!HREF_RE.test(url ?? ''))
      return `“${url}” is not a safe link. Use #anchor, /path or an https:// link`;
  }
  // a "[x](" left over means a broken link (e.g. a ")" inside the address)
  if (/\]\(/.test(v.replace(LINK_RE, ''))) return 'A link is not closed. Use the Link button.';
  return null;
}
const inlineText = (max: number) =>
  text(max).superRefine((v, ctx) => {
    const issue = inlineIssue(v);
    if (issue) ctx.addIssue({ code: 'custom', message: issue });
  });

// ───────── Body blocks (PUT /admin/insights/:id/blocks) ─────────

export const BLOCK_LIMIT = 200;
export const TABLE_LIMITS = { minColumns: 2, maxColumns: 6, maxRows: 30 } as const;
export const CODE_LANGUAGES = [
  'javascript',
  'typescript',
  'python',
  'bash',
  'json',
  'sql',
  'html',
  'css',
] as const;

const tableRow = z.object({
  isHeader: z.boolean(),
  cells: z
    .array(
      z
        .string()
        .trim()
        .max(1000)
        .superRefine((v, ctx) => {
          const issue = v ? inlineIssue(v) : null;
          if (issue) ctx.addIssue({ code: 'custom', message: issue });
        }),
    )
    .min(TABLE_LIMITS.minColumns, `At least ${TABLE_LIMITS.minColumns} columns`)
    .max(TABLE_LIMITS.maxColumns, `At most ${TABLE_LIMITS.maxColumns} columns`),
});

export const insightBlockSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('heading'),
    level: z.union([z.literal(2), z.literal(3)]),
    anchor: opt(slug(120)),
    text: text(255),
  }),
  z.object({ type: z.literal('paragraph'), text: inlineText(20000) }),
  z.object({
    type: z.literal('list'),
    ordered: z.boolean(),
    items: z.array(inlineText(2000)).min(1, 'Add at least one item').max(20, 'At most 20 items'),
  }),
  z.object({ type: z.literal('callout'), title: opt(text(255)), text: inlineText(5000) }),
  z.object({ type: z.literal('quote'), text: text(5000), cite: opt(text(255)) }),
  z.object({
    type: z.literal('image'),
    imageUrl: cloudinaryImage,
    imageAlt: text(255),
    caption: opt(text(1000)),
  }),
  z
    .object({
      type: z.literal('table'),
      rows: z.array(tableRow).min(1, 'Add at least one row').max(TABLE_LIMITS.maxRows, 'At most 30 rows'),
    })
    .superRefine((v, ctx) => {
      const n = v.rows[0]!.cells.length;
      v.rows.forEach((r, i) => {
        if (r.cells.length !== n)
          ctx.addIssue({
            code: 'custom',
            path: ['rows', i, 'cells'],
            message: 'Every row needs the same number of cells',
          });
        // only the first row can be the header: the website shows one header row
        if (i > 0 && r.isHeader)
          ctx.addIssue({
            code: 'custom',
            path: ['rows', i, 'isHeader'],
            message: 'Only the first row can be the header',
          });
      });
      if (v.rows.every((r) => r.cells.every((c) => !c)))
        ctx.addIssue({ code: 'custom', path: ['rows'], message: 'The table is empty' });
    }),
  z.object({
    type: z.literal('code'),
    language: opt(z.enum(CODE_LANGUAGES)),
    code: z
      .string()
      .max(20000)
      .refine((v) => v.trim() !== '', 'Fill this in'),
  }),
]);
export type InsightBlockInput = z.infer<typeof insightBlockSchema>;
export const insightBlocksSchema = z.object({
  blocks: z.array(insightBlockSchema).max(BLOCK_LIMIT, `At most ${BLOCK_LIMIT} blocks`),
});
export { INSIGHT_BLOCK_TYPES };

// ───────── Categories (global) ─────────

const categoryFields = {
  slug: slug(100),
  label: text(100),
  tag: text(100),
  color: opt(color),
};
export const createInsightCategorySchema = z.object(categoryFields);
export const updateInsightCategorySchema = z
  .object(categoryFields)
  .partial()
  .refine((x) => Object.keys(x).length > 0, 'Provide at least one field to update');
export const insightReorderSchema = z.object({
  ids: z
    .array(z.string().uuid())
    .min(1)
    .refine((ids) => new Set(ids).size === ids.length, 'Each category only once'),
});

// ───────── Articles ─────────

export const insightsListQuery = paginationQuery.extend({
  q: z.string().trim().max(255).optional(),
  categoryId: z.string().uuid().optional(),
  status: z.enum(SERVICE_STATUSES).optional(),
});

export const createInsightSchema = z.object({
  title: text(255),
  slug: slug(255),
  excerpt: text(5000),
  categoryId: z.string().uuid(),
});

/** label and href of the CTA button: both filled or both empty */
function checkCta(v: { ctaLabel?: string | null; ctaHref?: string | null }, ctx: z.RefinementCtx) {
  // one side alone is checked by the route, against what is already saved
  if (!('ctaLabel' in v) || !('ctaHref' in v)) return;
  if (((v.ctaLabel ?? null) === null) !== ((v.ctaHref ?? null) === null))
    ctx.addIssue({
      code: 'custom',
      path: [v.ctaLabel == null ? 'ctaLabel' : 'ctaHref'],
      message: 'Fill both the button label and its link, or neither',
    });
}

export const patchInsightSchema = z
  .object({
    title: text(255),
    slug: slug(255),
    excerpt: text(5000),
    categoryId: z.string().uuid(),
    color: opt(color),
    coverUrl: opt(cloudinaryImage),
    coverAlt: opt(text(255)),
    takeaways: z.array(text(500)).max(8, 'At most 8 takeaways'),
    readMinutes: z.preprocess(blankToNull, z.coerce.number().int().min(1).max(240).nullable().optional()),
    seoTitle: opt(text(255)),
    seoDescription: opt(text(320)),
    focusKeyword: opt(text(150)),
    keywords: z
      .array(text(100))
      .max(30, 'At most 30 keywords')
      .refine((v) => new Set(v.map((k) => k.toLowerCase())).size === v.length, 'Each keyword only once'),
    ctaHeading: opt(text(255)),
    ctaText: opt(text(5000)),
    ctaLabel: opt(text(100)),
    ctaHref: opt(href),
    publishedAt: opt(z.iso.date('Use a date like 2026-12-08')),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to update')
  .superRefine(checkCta);

export const insightFaqsSchema = z.object({
  items: z.array(z.object({ question: text(500), answer: inlineText(5000) })).max(15, 'At most 15 questions'),
});

export const RELATED_LIMIT = 3;
export const insightRelatedSchema = z.object({
  insightIds: z
    .array(z.string().uuid())
    .max(RELATED_LIMIT, `At most ${RELATED_LIMIT} related articles`)
    .refine((v) => new Set(v).size === v.length, 'Each article only once'),
});

export const publicInsightsQuery = z.object({
  /** the home page asks for the newest 6 */
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
