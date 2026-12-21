import { z } from 'zod';
import { SERVICE_STATUSES } from '../db/schema';
import { cursorParam, UUID_RE } from '../lib/cursor';
import { paginationQuery } from '../lib/pagination';

/*
 * Case studies: one schema per dashboard tab. The roadmap is a tree of typed blocks with the same
 * shape as the website's contract (exprovia-web-frontend src/schemas/caseStudyPage.schema.ts);
 * toRows() then splits it into plain rows. Nothing is ever saved as JSON or HTML.
 */

// ───────── Primitives ─────────

/** "" and "   " mean "not provided" */
const blankToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
/** A PATCH field: missing = leave as it is, null or "" = clear it */
const opt = <T extends z.ZodType>(schema: T) => z.preprocess(blankToNull, schema.nullable().optional());
/** A field inside a list or block: missing, null and "" all become null */
const maybe = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => blankToNull(v) ?? null, schema.nullable());
/** A list that may be left out */
const list = <T extends z.ZodType>(item: T, max: number, what: string) =>
  z.preprocess((v) => v ?? [], z.array(item).max(max, `At most ${max} ${what}`));

const text = (max: number) => z.string().trim().min(1, 'Fill this in').max(max, `At most ${max} characters`);

// Starts with a letter, single hyphens only: inside the public slugSchema, so every saved slug opens
const SLUG_RE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const slugMsg = 'Use lowercase letters, numbers and single hyphens, starting with a letter';
const slug = (max: number) =>
  z.string().trim().min(2, 'Needs at least 2 characters').max(max).regex(SLUG_RE, slugMsg);
const anchor = z.string().trim().min(1, 'Fill this in').max(80).regex(SLUG_RE, slugMsg);

/** A picture or video: a site path (/images/x.webp, not //host) or an https:// link. No javascript:, no data: */
export const MEDIA_RE = /^(\/(?!\/)\S*|https:\/\/\S+)$/;
const media = z
  .string()
  .trim()
  .min(1, 'Fill this in')
  .max(2000)
  .regex(MEDIA_RE, 'Use a site path like /images/x.webp or an https:// link (Cloudinary)');

const MAX_ITEMS = 30;
const MAX_CELLS = 8;
const steps = z.array(text(500)).min(1, 'Add at least one step').max(MAX_ITEMS, `At most ${MAX_ITEMS} steps`);
const items = <T extends z.ZodType>(item: T, what: string) =>
  z.array(item).min(1, `Add at least one ${what}`).max(MAX_ITEMS, `At most ${MAX_ITEMS} ${what}s`);
const severity = z.enum(['Low', 'Medium', 'High', 'Critical']);

// ───────── The 17 block types (same fields as the website's contract) ─────────

const factsBlock = z.object({
  type: z.literal('facts'),
  layout: maybe(z.enum(['list', 'cards'])),
  items: items(z.object({ label: text(255), detail: text(5000) }), 'fact'),
});

const tableBlock = z
  .object({
    type: z.literal('table'),
    caption: text(255),
    columns: z
      .array(text(255))
      .min(2, 'A table needs at least 2 columns')
      .max(MAX_CELLS, `At most ${MAX_CELLS} columns`),
    rows: items(z.array(text(1000)).max(MAX_CELLS, `At most ${MAX_CELLS} cells`), 'row'),
    badgeColumns: list(text(255), MAX_CELLS, 'badge columns'),
  })
  .superRefine((b, ctx) => {
    b.rows.forEach((row, i) => {
      if (row.length !== b.columns.length)
        ctx.addIssue({
          code: 'custom',
          path: ['rows', i],
          message: `Every row needs ${b.columns.length} cells, one per column`,
        });
    });
    b.badgeColumns.forEach((name, i) => {
      if (!b.columns.includes(name))
        ctx.addIssue({ code: 'custom', path: ['badgeColumns', i], message: `“${name}” is not a column` });
    });
  });

const workflowBlock = z.object({ type: z.literal('workflow'), label: text(255), steps });

const sideShape = z.object({ label: text(255), steps });
const comparisonBlock = z.object({ type: z.literal('comparison'), before: sideShape, after: sideShape });

const timelineBlock = z.object({
  type: z.literal('timeline'),
  items: items(z.object({ when: maybe(text(60)), title: text(255), detail: text(5000) }), 'milestone'),
});

const paragraphBlock = z.object({ type: z.literal('paragraph'), text: text(20_000) });

const riskMatrixBlock = z.object({
  type: z.literal('riskMatrix'),
  matrixCaption: maybe(text(255)),
  registerCaption: maybe(text(255)),
  risks: items(
    z.object({
      name: text(255),
      likelihood: z.enum(['Low', 'Medium', 'High'], 'Likelihood is Low, Medium or High (not Critical)'),
      impact: severity,
      severity,
      mitigation: text(5000),
      recovery: text(5000),
    }),
    'risk',
  ),
});

const decisionsBlock = z.object({
  type: z.literal('decisions'),
  items: items(
    z.object({
      title: text(255),
      problem: text(5000),
      options: text(5000),
      approach: text(5000),
      rationale: text(5000),
      tradeoffs: text(5000),
    }),
    'decision',
  ),
});

const architectureBlock = z.object({
  type: z.literal('architecture'),
  caption: maybe(text(255)),
  flow: items(
    z.discriminatedUnion('kind', [
      z.object({
        kind: z.literal('node'),
        title: text(255),
        detail: maybe(text(5000)),
        tags: list(text(100), MAX_ITEMS, 'tags'),
      }),
      z.object({
        kind: z.literal('branches'),
        items: z
          .array(
            z.object({
              title: text(255),
              detail: maybe(text(5000)),
              steps: list(text(500), MAX_ITEMS, 'steps'),
            }),
          )
          .min(1, 'Add at least one path')
          .max(4, 'At most 4 parallel paths'),
      }),
    ]),
    'layer',
  ),
});

const disclosureBlock = z.object({
  type: z.literal('disclosure'),
  summary: text(255),
  workflows: list(z.object({ label: text(255), steps }), MAX_ITEMS, 'workflows'),
  text: maybe(text(20_000)),
});

const chatWireframeBlock = z.object({
  type: z.literal('chatWireframe'),
  caption: maybe(text(255)),
  assistantName: text(100),
  assistantStatus: maybe(text(100)),
  greeting: text(5000),
  shortcuts: list(text(255), MAX_ITEMS, 'shortcuts'),
  placeholder: maybe(text(150)),
  notes: list(z.object({ title: text(255), detail: text(5000) }), MAX_ITEMS, 'notes'),
});

const chatDemoBlock = z.object({
  type: z.literal('chatDemo'),
  title: text(255),
  badge: maybe(text(60)),
  assistantName: text(100),
  scenarios: items(
    z.object({
      name: text(255),
      title: text(255),
      question: text(5000),
      answer: text(20_000),
      source: text(5000),
      steps,
    }),
    'scenario',
  ),
});

const adminPreviewBlock = z.object({
  type: z.literal('adminPreview'),
  caption: text(255),
  panels: items(
    z.object({
      title: text(255),
      items: items(z.object({ label: text(255), status: text(120) }), 'status line'),
    }),
    'panel',
  ),
});

const videoBlock = z.object({
  type: z.literal('video'),
  src: media,
  poster: media,
  label: text(255),
  caption: maybe(text(255)),
  description: maybe(text(20_000)),
});

const metricsBlock = z.object({ type: z.literal('metrics') });

const distributionBlock = z.object({
  type: z.literal('distribution'),
  caption: text(255),
  segments: z
    .array(
      z.object({
        value: z.coerce
          .number('Use a number')
          .positive('Use a number above 0')
          .max(999_999_999_999, 'Too big a number'),
        label: text(255),
      }),
    )
    .min(1, 'Add at least one segment')
    .max(4, 'At most 4 segments'),
});

const ctaBlock = z.object({ type: z.literal('cta') });

export const caseStudyBlockSchema = z.discriminatedUnion('type', [
  factsBlock,
  tableBlock,
  workflowBlock,
  comparisonBlock,
  timelineBlock,
  paragraphBlock,
  riskMatrixBlock,
  decisionsBlock,
  architectureBlock,
  disclosureBlock,
  chatWireframeBlock,
  chatDemoBlock,
  adminPreviewBlock,
  videoBlock,
  metricsBlock,
  distributionBlock,
  ctaBlock,
]);
export type CaseStudyBlockInput = z.output<typeof caseStudyBlockSchema>;

// ───────── Roadmap: phases → sections → blocks, saved as a whole ─────────

const sectionSchema = z.object({
  anchor,
  navLabel: text(80),
  title: text(255),
  intro: maybe(text(5000)),
  aliases: list(anchor, 10, 'aliases'),
  blocks: list(caseStudyBlockSchema, 20, 'blocks in a section'),
});

const phaseSchema = z
  .object({
    title: text(150),
    summary: maybe(text(255)),
    /** optional: a picture for the phase; without alt text the website uses the phase title */
    imageUrl: maybe(media),
    imageAlt: maybe(text(255)),
    sections: z
      .array(sectionSchema)
      .min(1, 'A phase needs at least one section')
      .max(15, 'At most 15 sections in a phase'),
  })
  .superRefine((p, ctx) => {
    if (p.imageAlt && !p.imageUrl)
      ctx.addIssue({
        code: 'custom',
        path: ['imageUrl'],
        message: 'Add the picture link, or clear the alt text',
      });
  });

export const roadmapSchema = z
  .object({ phases: z.array(phaseSchema).max(10, 'At most 10 phases') })
  .superRefine(({ phases }, ctx) => {
    const seen = new Set<string>();
    phases.forEach((p, pi) =>
      p.sections.forEach((s, si) => {
        const at = ['phases', pi, 'sections', si];
        [s.anchor, ...s.aliases].forEach((a, ai) => {
          if (seen.has(a))
            ctx.addIssue({
              code: 'custom',
              path: ai === 0 ? [...at, 'anchor'] : [...at, 'aliases', ai - 1],
              message: `The anchor “${a}” is used twice on this page`,
            });
          seen.add(a);
        });
        const last = pi === phases.length - 1 && si === p.sections.length - 1;
        s.blocks.forEach((b, bi) => {
          if (b.type === 'cta' && !last)
            ctx.addIssue({
              code: 'custom',
              path: [...at, 'blocks', bi],
              message: 'The contact block goes in the last section of the last phase',
            });
        });
      }),
    );
  });
export type RoadmapInput = z.output<typeof roadmapSchema>;

// ───────── The other tabs ─────────

export const createCaseStudySchema = z.object({
  slug: slug(255),
  client: text(255),
  headline: text(255),
  summary: text(1000),
});

export const patchCaseStudySchema = z
  .object({
    slug: slug(255),
    client: text(255),
    headline: text(255),
    summary: text(1000),
    demo: z.boolean(),
    /** the project (Work item) it is about; null = none */
    workId: opt(z.string().uuid()),
    coverUrl: opt(media),
    coverAlt: opt(text(255)),
    heroHeadline: opt(text(255)),
    heroEyebrow: opt(text(150)),
    coverCaption: opt(text(255)),
    showcaseTitle: opt(text(255)),
    showcaseEyebrow: opt(text(150)),
    showcaseIntro: opt(text(5000)),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to update');

const MAX_LIST = 12;
const listOf = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item).max(MAX_LIST, `At most ${MAX_LIST}`) });

export const metricsSchema = listOf(
  z.object({ value: text(40), label: text(120), detail: maybe(text(255)) }),
);
export const heroFactsSchema = listOf(z.object({ label: text(80), value: text(150) }));
export const slidesSchema = listOf(
  z.object({ src: media, alt: text(255), title: text(120), caption: maybe(text(5000)) }),
);

export const caseStudiesListQuery = paginationQuery.extend({
  q: z.string().trim().max(255).optional(),
  status: z.enum(SERVICE_STATUSES).optional(),
});

// ───────── Public list: cursor pagination ─────────

/** Where the list stopped: the last case study's sort key (its Mappings order, client, id) */
export type CaseStudyCursor = { order: number; client: string; id: string };

/** A page of the public list when the website sends no ?limit= */
export const CASE_STUDY_PAGE_SIZE = 12;

export const publicCaseStudiesQuery = z.object({
  /** page size, 1–100; left out: 12 */
  limit: z.coerce.number().int().min(1).max(100).default(CASE_STUDY_PAGE_SIZE),
  /** meta.nextCursor of the page before; left out: the first page */
  cursor: cursorParam<CaseStudyCursor>(([order, client, id]) =>
    Number.isInteger(order) &&
    Math.abs(order as number) <= 2_147_483_647 && // a Postgres integer
    typeof client === 'string' &&
    client.length <= 255 &&
    typeof id === 'string' &&
    UUID_RE.test(id)
      ? { order: order as number, client, id }
      : null,
  ).optional(),
});
