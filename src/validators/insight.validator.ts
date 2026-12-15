import { z } from 'zod';
import { INSIGHT_BLOCK_TYPES, SERVICE_STATUSES } from '../db/schema';
import { paginationQuery } from '../lib/pagination';
import { HREF_RE } from './service.validator';

/*
 * Insights (blog): one schema per dashboard tab. Admin never writes JSON or HTML: the body is a list of
 * typed blocks, and running text may only hold the marks of INLINE_RE (see inlineText).
 */

// ───────── Primitives ─────────

/** "" and "   " mean "not provided": saved as null */
const blankToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
/** An optional field: missing = leave as it is, null or "" = clear it */
const opt = <T extends z.ZodType>(schema: T) => z.preprocess(blankToNull, schema.nullable().optional());

const text = (max: number) => z.string().trim().min(1, 'Fill this in').max(max, `At most ${max} characters`);

/** Slugs and anchors: "ai-agent-development-process" */
// Starts with a letter, single hyphens only: inside the public slugSchema, so every saved slug opens
const SLUG_RE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const slugMsg = 'Use lowercase letters, numbers and single hyphens, starting with a letter';
const slug = (max: number) => z.string().trim().min(2).max(max).regex(SLUG_RE, slugMsg);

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

/**
 * The marks running text may hold (Markdown, one line each; the dashboard and the website read the same):
 *   ***words***  bold and italic      **words**  bold      *words*  italic
 *   ~~words~~    struck through        `words`    code      [words](/path | #anchor | https://…)  link
 * A mark needs words right inside it ("*word*", not "* word *"), so "2 * 3 * 4" stays plain text.
 * Groups: 1 bold+italic, 2 bold, 3 italic, 4 struck, 5 code, 6 link text, 7 link address.
 */
export const INLINE_RE =
  /\*\*\*(?!\s)([^*\n]+?)(?<!\s)\*\*\*|\*\*(?!\s)([^*\n]+?)(?<!\s)\*\*|\*(?!\s)([^*\n]+?)(?<!\s)\*|~~(?!\s)([^~\n]+?)(?<!\s)~~|`([^`\n]+)`|\[([^\]\n]+)\]\(([^)\n]+)\)/g;

/** [text](link) with any link; the link is checked on its own */
const LINK_RE = /\[([^\]\n]*)\]\(([^)\n]*)\)/g;

/**
 * Running text (paragraph, list item, callout, table cell, FAQ answer): plain text with the marks of
 * INLINE_RE; links only to /path, #anchor or https://…. No HTML tag.
 */
export function inlineIssue(v: string): string | null {
  if (/<\/?[a-z!][^>]*>/i.test(v)) return 'HTML is not allowed. Use the buttons above the box.';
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
    publishedAt: opt(z.iso.date('Use a date like 2026-12-08')),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to update');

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

// ───────── Public list: cursor pagination ─────────

/** Where the list stopped: the last card's sort key (date, title, id), the order of the list */
export type InsightCursor = { date: string; title: string; id: string };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A day that exists: 2031-02-28 yes, 2031-02-30 or 2031-13-45 no (Postgres would refuse it: a 500) */
export function isRealDate(v: string) {
  if (!DATE_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** The cursor the website gets in meta.nextCursor: opaque base64url, it only sends it back */
export const encodeInsightCursor = (c: InsightCursor) =>
  Buffer.from(JSON.stringify([c.date, c.title, c.id]), 'utf8').toString('base64url');

function decodeInsightCursor(v: string): InsightCursor | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(v, 'base64url').toString('utf8'));
    if (!Array.isArray(parsed) || parsed.length !== 3) return null;
    const [date, title, id] = parsed as unknown[];
    if (typeof date !== 'string' || !isRealDate(date)) return null;
    if (typeof title !== 'string' || typeof id !== 'string' || !UUID_RE.test(id)) return null;
    return { date, title, id };
  } catch {
    return null;
  }
}

/** A page of the public list when the website sends no ?limit= */
export const INSIGHT_PAGE_SIZE = 12;

export const publicInsightsQuery = z.object({
  /** page size, 1–100; left out: 12 */
  limit: z.coerce.number().int().min(1).max(100).default(INSIGHT_PAGE_SIZE),
  /** meta.nextCursor of the page before; left out: the first page */
  cursor: z
    .string()
    .max(2000)
    .transform((v, ctx) => {
      const c = decodeInsightCursor(v);
      if (c) return c;
      ctx.addIssue({ code: 'custom', message: 'Not a valid cursor: send meta.nextCursor of the last page' });
      return z.NEVER;
    })
    .optional(),
  /** only this category (its slug, the id of GET /insight-categories) */
  category: z
    .string()
    .max(255)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use a category id from /insight-categories')
    .optional(),
  /** true: only this site's "Editor's pick" articles */
  featured: z.enum(['true', 'false']).optional(),
});
