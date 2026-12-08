/**
 * Copied from exprovia-web-frontend src/schemas/caseStudyPage.schema.ts (branch ashish, commit 01a4f5e).
 * The website checks every case study API answer with caseStudyPageSchema; the tests do the same.
 * Refresh this file when the website's contract changes.
 */
/**
 * Content contract for case study pages (/case-studies/[slug]).
 *
 * The API returns JSON that parses with `caseStudyPageSchema`, and the page
 * types are inferred from it. The rules match the service and solution pages:
 * - `null`, `""` and missing values all mean "not provided".
 * - A page is a list of phases. A phase holds sections, and a section holds
 *   content blocks that the frontend draws by their `type`.
 * - Labels that the page can derive (captions, headings) have defaults.
 *
 * This file imports only zod, so `npm run schema:case-study` can turn it into
 * the JSON Schema at docs/case-study/case-study.schema.json.
 */
import { z } from 'zod';

const blankToUndefined = (value: unknown) =>
  value === null || (typeof value === 'string' && value.trim() === '') ? undefined : value;

const optional = <T extends z.ZodType>(schema: T) => z.preprocess(blankToUndefined, schema.optional());

const list = <T extends z.ZodType>(item: T) => z.preprocess((value) => value ?? [], z.array(item));

const text = z.string().trim().min(1);
const slug = text.regex(/^[a-z][a-z0-9-]*$/, 'Use lowercase letters, digits and hyphens');
const media = text.refine(
  (src) => /^\/(?!\/)|^https:\/\//.test(src),
  'Expected a site path such as /images/x.webp or an HTTPS URL',
);
const steps = z.array(text).min(1).describe('Ordered steps, first to last.');

const image = z
  .object({
    src: media.describe('Site path or HTTPS URL of the image.'),
    alt: text.describe('What the image shows, for screen readers.'),
  })
  .describe('An image with alternative text.');

const metric = z.object({
  value: text.describe('The figure as displayed, e.g. "30%" or "25 sec".'),
  label: text.describe('What the figure measures.'),
  detail: optional(text).describe('Basis or context for the figure.'),
});

const fact = z.object({
  label: text,
  detail: text,
});

const severity = z.enum(['Low', 'Medium', 'High', 'Critical']);

// ───────── Content blocks ─────────

const factsBlock = z
  .object({
    type: z.literal('facts'),
    layout: optional(z.enum(['list', 'cards']))
      .default('list')
      .describe('list: label and detail rows. cards: a numbered card grid.'),
    items: z.array(fact).min(1),
  })
  .describe('Labelled statements, as rows or as cards.');

const tableBlock = z
  .object({
    type: z.literal('table'),
    caption: text.describe('Title shown above the table.'),
    columns: z.array(text).min(2).describe('Column headings. The first column labels each row.'),
    rows: z.array(z.array(text).min(2)).min(1).describe('One array of cells per row, in column order.'),
    badgeColumns: list(text).describe(
      'Column headings whose cells render as coloured badges: P0, P1, Low, Medium, High, Critical and the test statuses get their own colours.',
    ),
  })
  .refine(
    ({ columns, rows }) => rows.every((row) => row.length === columns.length),
    'Every row needs one cell per column',
  )
  .describe('A table that turns into stacked cards on phones.');

const workflowBlock = z
  .object({
    type: z.literal('workflow'),
    label: text,
    steps,
  })
  .describe('A numbered sequence of steps.');

const comparisonBlock = z
  .object({
    type: z.literal('comparison'),
    before: z.object({ label: text, steps }).describe('The current process, tagged "Today".'),
    after: z.object({ label: text, steps }).describe('The proposed process, tagged "Pilot".'),
  })
  .describe('Two workflows side by side: today and proposed.');

const timelineBlock = z
  .object({
    type: z.literal('timeline'),
    items: z
      .array(
        z.object({
          when: optional(text).describe('Period badge, e.g. "Weeks 1–2".'),
          title: text,
          detail: text,
        }),
      )
      .min(1),
  })
  .describe('Milestones on a vertical timeline.');

const paragraphBlock = z.object({ type: z.literal('paragraph'), text }).describe('A paragraph of body text.');

const riskMatrixBlock = z
  .object({
    type: z.literal('riskMatrix'),
    matrixCaption: optional(text).default('Risk matrix · likelihood by impact'),
    registerCaption: optional(text).default('Risk register'),
    risks: z
      .array(
        z.object({
          name: text,
          likelihood: z.enum(['Low', 'Medium', 'High']),
          impact: severity,
          severity: severity.describe('Overall rating shown as a badge.'),
          mitigation: text,
          recovery: text,
        }),
      )
      .min(1),
  })
  .describe(
    'A likelihood by impact heat map plus a register table. Impact columns span the lowest to highest impact used.',
  );

const decisionsBlock = z
  .object({
    type: z.literal('decisions'),
    items: z
      .array(
        z.object({
          title: text,
          problem: text,
          options: text.describe('The alternatives considered.'),
          approach: text.describe('The selected approach.'),
          rationale: text,
          tradeoffs: text,
        }),
      )
      .min(1),
  })
  .describe('Engineering decisions as expandable records. The first is open.');

const architectureBlock = z
  .object({
    type: z.literal('architecture'),
    caption: optional(text).default('System architecture'),
    flow: z
      .array(
        z.discriminatedUnion('kind', [
          z
            .object({
              kind: z.literal('node'),
              title: text,
              detail: optional(text),
              tags: list(text).describe('Technologies shown as chips.'),
            })
            .describe('One layer of the system.'),
          z
            .object({
              kind: z.literal('branches'),
              items: z
                .array(
                  z.object({
                    title: text,
                    detail: optional(text),
                    steps: list(text).describe('The path through this branch.'),
                  }),
                )
                .min(1)
                .max(4),
            })
            .describe('Parallel paths drawn as columns.'),
        ]),
      )
      .min(1)
      .describe('Layers from top to bottom, connected in order.'),
  })
  .describe('A layered architecture diagram.');

const disclosureBlock = z
  .object({
    type: z.literal('disclosure'),
    summary: text.describe('The clickable heading.'),
    workflows: list(z.object({ label: text, steps })),
    text: optional(text),
  })
  .describe('Supporting detail that stays collapsed until opened.');

const chatWireframeBlock = z
  .object({
    type: z.literal('chatWireframe'),
    caption: optional(text).default('Conceptual chat wireframe'),
    assistantName: text,
    assistantStatus: optional(text),
    greeting: text,
    shortcuts: list(text),
    placeholder: optional(text).default('Type your question…'),
    notes: list(z.object({ title: text, detail: text })).describe('Design notes shown beside the wireframe.'),
  })
  .describe('A static mockup of a chat widget with design notes.');

const chatDemoBlock = z
  .object({
    type: z.literal('chatDemo'),
    title: text,
    badge: optional(text).default('Sample data'),
    assistantName: text,
    scenarios: z
      .array(
        z.object({
          name: text.describe('Button label.'),
          title: text.describe('Heading of the trace panel.'),
          question: text,
          answer: text,
          source: text,
          steps,
        }),
      )
      .min(1),
  })
  .describe('An interactive demo that switches between sample conversations.');

const adminPreviewBlock = z
  .object({
    type: z.literal('adminPreview'),
    caption: text,
    panels: z
      .array(
        z.object({
          title: text,
          items: z.array(z.object({ label: text, status: text })).min(1),
        }),
      )
      .min(1),
  })
  .describe('Panels from an admin screen, each with labelled statuses.');

const videoBlock = z
  .object({
    type: z.literal('video'),
    src: media.describe('MP4 file. Plays muted on loop while on screen.'),
    poster: media.describe('Still image shown before the video plays.'),
    label: text.describe('What the video shows, for screen readers.'),
    caption: optional(text),
    description: optional(text).describe('A text description of the video, shown in a disclosure.'),
  })
  .describe('A silent looping video.');

const metricsBlock = z
  .object({ type: z.literal('metrics') })
  .describe("Shows the page's top-level metrics as large figures.");

const distributionBlock = z
  .object({
    type: z.literal('distribution'),
    caption: text,
    segments: z
      .array(
        z.object({
          value: z.number().positive().describe('Share, in any unit.'),
          label: text,
        }),
      )
      .min(1)
      .max(4),
  })
  .describe('A proportional bar, such as how volume splits by outcome.');

const ctaBlock = z
  .object({ type: z.literal('cta') })
  .describe('The contact buttons. The section that holds it gets the dark call-to-action style.');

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

const section = z.object({
  id: slug.describe('Anchor id, unique on the page. Used in the URL hash.'),
  navLabel: text.describe('Short label in the roadmap navigation.'),
  title: text.describe('Section heading.'),
  intro: optional(text).describe('Lead paragraph under the heading.'),
  aliases: list(slug).describe('Extra anchor ids that lead to this section.'),
  blocks: list(caseStudyBlockSchema).describe('Content, drawn in order.'),
});

const phase = z.object({
  title: text,
  summary: optional(text).describe('One line under the phase heading.'),
  sections: z.array(section).min(1),
});

/** Fields shared by the page and the index used in listings. */
const summaryShape = {
  slug: slug.describe('URL segment: /case-studies/{slug}.'),
  client: text.describe('Client or product name.'),
  headline: text.describe('Title used on listing cards.'),
  summary: text.describe('One or two sentences. Also the meta description.'),
  demo: optional(z.boolean())
    .default(false)
    .describe(
      'Illustrative studies are labelled as demonstrations and kept out of search results and the sitemap.',
    ),
  cover: image.describe('The hero image. Also used on listing cards and for social sharing.'),
  metrics: list(metric).describe(
    'Headline results. The hero shows the first three; a metrics block shows all.',
  ),
};

export const caseStudySummarySchema = z.object(summaryShape);

export const caseStudyPageSchema = z
  .object({
    ...summaryShape,
    hero: z.object({
      eyebrow: optional(text).default('Software engineering case study'),
      headline: text.describe("The page's H1."),
      coverCaption: optional(text).describe('Caption on the hero image.'),
      facts: list(z.object({ label: text, value: text })).describe(
        'Project facts in the grid below the hero.',
      ),
      demoSectionId: optional(slug).describe(
        'Section that the "Try the Interactive Demo" button opens. The button is hidden without it.',
      ),
    }),
    showcase: optional(
      z.object({
        eyebrow: optional(text).default('Product screens'),
        title: text,
        intro: optional(text),
        slides: z
          .array(
            image.extend({
              title: text.describe('Short name of the screen.'),
              caption: optional(text).describe('What the screen shows.'),
            }),
          )
          .min(1)
          .describe(
            'Screens that crossfade with a slow zoom, with no controls. Use 16:10 images cropped to the screen.',
          ),
      }),
    ).describe(
      'A slideshow of product screens between the hero and the roadmap. Leave it out to hide the band.',
    ),
    phases: z.array(phase).min(1),
  })
  .superRefine(({ phases, hero }, context) => {
    const ids = new Set<string>();
    for (const { sections } of phases)
      for (const { id, aliases } of sections)
        for (const anchor of [id, ...aliases]) {
          if (ids.has(anchor))
            context.addIssue({
              code: 'custom',
              message: `Duplicate section anchor "${anchor}"`,
            });
          ids.add(anchor);
        }
    if (hero.demoSectionId && !ids.has(hero.demoSectionId))
      context.addIssue({
        code: 'custom',
        path: ['hero', 'demoSectionId'],
        message: `No section has the id "${hero.demoSectionId}"`,
      });
  });

export type CaseStudySummary = z.output<typeof caseStudySummarySchema>;
export type CaseStudy = z.output<typeof caseStudyPageSchema>;
export type CaseStudyInput = z.input<typeof caseStudyPageSchema>;
export type CaseStudyBlock = z.output<typeof caseStudyBlockSchema>;
export type CaseStudyPhase = CaseStudy['phases'][number];
export type CaseStudySection = CaseStudyPhase['sections'][number];
