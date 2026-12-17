import { z } from 'zod';
import { paginationQuery } from '../lib/pagination';
import { lucideIcon } from './common.validator';
import { SERVICE_STATUSES } from '../db/schema';

const text = (max: number) => z.string().trim().min(1).max(max);
const blankToNull = (v: unknown) => (v === '' ? null : v);
const optionalText = (max: number) =>
  z.preprocess(blankToNull, z.string().trim().max(max).nullable().optional());
const media = z
  .string()
  .trim()
  .regex(/^(\/(?!\/)|https:\/\/)/, 'Use an https:// link or a site path that starts with /images/')
  .max(2000);
const optionalMedia = z.preprocess(blankToNull, media.nullable().optional());
const optionalLiveUrl = z.preprocess(
  blankToNull,
  z
    .string()
    .trim()
    .regex(/^https:\/\/\S+$/, 'Use the full https:// address')
    .max(2000)
    .nullable()
    .optional(),
);
/** A button's target: a part of the page (#contact), a site path (/faq) or a full https:// address */
const href = z
  .string()
  .trim()
  .regex(
    /^(#[A-Za-z][\w-]*|\/(?!\/)\S*|https:\/\/\S+)$/,
    'Use #part-of-page, a site path such as /faq, or an https:// link',
  )
  .max(2000);

const optionalIcon = z.preprocess(blankToNull, lucideIcon.nullable().optional());
const slug = (max: number) =>
  z
    .string()
    .trim()
    .min(2)
    .regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and single hyphens')
    .max(max);
const ids = (max: number, what: string) =>
  z
    .array(z.string().uuid())
    .max(max)
    .refine((list) => new Set(list).size === list.length, `Each ${what} can be picked only once`);
const optionalSize = z.preprocess(blankToNull, z.string().uuid().nullable().optional());

export const workListQuery = paginationQuery.extend({
  q: z.string().trim().max(255).optional(),
  status: z.enum(SERVICE_STATUSES).optional(),
  categoryId: z.string().uuid().optional(),
});

// ── Industries (work_categories) ─────────────────────────────────────────────────────────────

const workCategoryFields = {
  slug: slug(100),
  name: text(150),
  position: z.number().int().min(0),
  status: z.enum(SERVICE_STATUSES),
};
export const workCategorySchema = z.object({
  ...workCategoryFields,
  position: workCategoryFields.position.default(0),
  status: workCategoryFields.status.default('draft'),
});
// No defaults on update: a rename must not reset status to draft or position to 0.
export const updateWorkCategorySchema = z
  .object(workCategoryFields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Send at least one field');

// ── The catalog ──────────────────────────────────────────────────────────────────────────────

const partialOf = <T extends z.ZodRawShape>(shape: T) =>
  z
    .object(shape)
    .partial()
    .refine((v) => Object.keys(v).length > 0, 'Send at least one field');

// a project size (One Page … Enterprise): the order is the meter's order
const sizeFields = { slug: slug(100), name: text(150) };
export const workSizeSchema = z.object(sizeFields);
export const updateWorkSizeSchema = partialOf(sizeFields);

const alternativeNames = z
  .array(text(120))
  .max(12)
  .refine(
    (list) => new Set(list.map((x) => x.toLowerCase())).size === list.length,
    'Each alternative only once',
  );

/** One technology on one project, with what the stack section says about it there */
const stackEntry = z.object({
  technologyId: z.string().uuid(),
  layer: optionalText(120),
  summary: optionalText(2000),
  whyUsed: optionalText(5000),
  compareNote: optionalText(2000),
  alternatives: alternativeNames.default([]),
});
const stackList = (max: number, what: string) =>
  z
    .array(stackEntry)
    .max(max)
    .refine(
      (list) => new Set(list.map((x) => x.technologyId)).size === list.length,
      `Each ${what} can be picked only once`,
    );
export type StackEntry = z.output<typeof stackEntry>;

/** One card of the plugins section on a project: the job, then the plugins that do it, with what each did */
const pluginCard = z.object({
  icon: optionalIcon,
  stage: optionalText(120),
  name: text(150),
  description: optionalText(1000),
  items: z
    .array(z.object({ integrationId: z.string().uuid(), title: text(150), note: optionalText(1000) }))
    .max(30),
});
const pluginCards = z
  .array(pluginCard)
  .max(12)
  .superRefine((cards, ctx) => {
    const seen = new Set<string>();
    cards.forEach((card, c) =>
      card.items.forEach((item, i) => {
        if (seen.has(item.integrationId))
          ctx.addIssue({
            code: 'custom',
            path: [c, 'items', i, 'integrationId'],
            message: 'This plugin is already in a card',
          });
        seen.add(item.integrationId);
      }),
    );
  });
export type PluginCard = z.output<typeof pluginCard>;

const technologyFields = {
  slug: slug(100),
  name: text(150),
  logoSrc: optionalMedia,
  layer: optionalText(120),
  summary: optionalText(2000),
  whyUsed: optionalText(5000),
  compareNote: optionalText(2000),
  alternatives: alternativeNames,
};
export const workTechnologySchema = z.object({
  ...technologyFields,
  alternatives: technologyFields.alternatives.default([]),
});
export const updateWorkTechnologySchema = partialOf(technologyFields);

const integrationGroupFields = {
  slug: slug(100),
  stage: optionalText(120),
  name: text(150),
  description: optionalText(1000),
  icon: optionalIcon,
};
export const workIntegrationGroupSchema = z.object(integrationGroupFields);
export const updateWorkIntegrationGroupSchema = partialOf(integrationGroupFields);

const integrationFields = {
  slug: slug(100),
  name: text(150),
  logoSrc: optionalMedia,
  note: optionalText(1000),
  groupId: z.preprocess(blankToNull, z.string().uuid().nullable().optional()),
};
export const workIntegrationSchema = z.object(integrationFields);
export const updateWorkIntegrationSchema = partialOf(integrationFields);

/** ?q= search for the catalog pickers */
export const catalogListQuery = z.object({ q: z.string().trim().max(150).optional() });

// ── One project ──────────────────────────────────────────────────────────────────────────────

// PATCH body: only the keys a tab sends. No .default() here: zod keeps defaults in .partial(),
// so a default would overwrite (and for lists, delete) every field the tab did not send.
/** /work/<these> are lists of the public API, so no project can have them as its address */
export const RESERVED_WORK_SLUGS = ['cards', 'featured', 'filters', 'industries'];

const workSlug = slug(160).refine(
  (v) => !RESERVED_WORK_SLUGS.includes(v),
  'This address is taken by the website: pick another',
);

export const workInputSchema = z.object({
  slug: workSlug,
  title: text(255),
  tagline: optionalText(255),
  summary: optionalText(1000),
  liveUrl: optionalLiveUrl,
  screenshotSrc: optionalMedia,
  screenshotAlt: optionalText(1000),
  theme: optionalText(120),
  sizeFromId: optionalSize,
  sizeToId: optionalSize,
  // the hero: the line under the tagline (empty: written from the stack), its buttons, the facts grid's labels
  heroText: optionalText(500),
  heroCaseStudyLabel: text(80),
  heroLiveLabel: text(80),
  heroIndustriesLabel: text(80),
  heroBuiltForLabel: text(80),
  heroPlatformsLabel: text(80),
  heroPlatformNote: optionalText(500),
  heroThemeLabel: text(80),
  heroSizeLabel: text(80),
  heroBuiltWithLabel: text(80),
  heroSeeAllLabel: text(80),
  heroFeaturesLabel: text(80),
  // the "Project overview" section: heading, text, the case study button, the scope card's labels
  overviewEyebrow: text(80),
  overviewTitle: text(160),
  overviewTitleAccent: optionalText(160),
  overviewText: text(5000),
  overviewCaseStudyId: z.preprocess(blankToNull, z.string().uuid().nullable().optional()),
  overviewCaseStudyLabel: text(80),
  overviewScopeLabel: text(80),
  overviewScopeLinkLabel: text(80),
  // the "Project workflow" section: its heading, then the steps in order
  workflowEyebrow: text(80),
  workflowTitle: text(160),
  workflowTitleAccent: optionalText(160),
  workflowIntro: text(1000),
  workflowSteps: z
    .array(z.object({ icon: optionalIcon, title: text(150), description: optionalText(1000) }))
    .max(20),
  // the tech stack section's heading
  stackEyebrow: text(80),
  stackTitle: text(160),
  stackTitleAccent: optionalText(160),
  stackIntro: text(1000),
  // the "Plugins & integrations" section's heading
  pluginsEyebrow: text(80),
  pluginsTitle: text(160),
  pluginsTitleAccent: optionalText(160),
  pluginsIntro: text(1000),
  // the FAQ section, top to bottom
  faqEyebrow: text(80),
  faqTitle: text(160),
  faqTitleAccent: optionalText(160),
  faqIntro: text(1000),
  faqCtaAvatarSrc: optionalMedia,
  faqCtaAvatarAlt: optionalText(255),
  faqCtaTitle: text(160),
  faqCtaText: text(1000),
  faqCtaButtonLabel: text(80),
  faqCtaButtonHref: href,
  faqCtaLinkLabel: text(80),
  faqCtaLinkHref: z.preprocess(blankToNull, href.nullable().optional()),
  sortOrder: z.number().int().min(0),
  seoTitle: optionalText(255),
  seoDescription: optionalText(1000),
  categoryIds: ids(10, 'industry'),
  // the features, written on this project, each with its icon (the hero's Features box)
  features: z
    .array(z.object({ icon: optionalIcon, name: text(150) }))
    .max(40)
    .superRefine((list, ctx) => {
      const seen = new Set<string>();
      list.forEach((f, i) => {
        const key = f.name.toLowerCase();
        if (seen.has(key))
          ctx.addIssue({ code: 'custom', path: [i, 'name'], message: 'This feature is already in the list' });
        seen.add(key);
      });
    }),
  // the stack: ids only (each keeps its text on the project, or starts with the catalog's) …
  platformIds: ids(20, 'platform'),
  builtWithIds: ids(40, 'technology'),
  // … or with the text written for this project
  platforms: stackList(20, 'platform'),
  builtWith: stackList(40, 'technology'),
  // the plugins section's cards, in order, each with its plugins
  integrationGroups: pluginCards,
  gallery: z.array(z.object({ src: media, alt: text(1000), caption: optionalText(1000) })).max(30),
  faqs: z.array(z.object({ question: text(255), answer: text(5000) })).max(20),
  relatedIds: ids(12, 'project'),
});

export const updateWorkSchema = workInputSchema
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Send at least one field')
  .superRefine((v, ctx) => {
    for (const [ids, entries] of [
      ['platformIds', 'platforms'],
      ['builtWithIds', 'builtWith'],
    ] as const)
      if (v[ids] && v[entries])
        ctx.addIssue({ code: 'custom', path: [entries], message: `Send ${ids} or ${entries}, not both` });
    const platforms = v.platforms?.map((x) => x.technologyId) ?? v.platformIds;
    const builtWith = v.builtWith?.map((x) => x.technologyId) ?? v.builtWithIds;
    if ((platforms ?? []).some((id) => builtWith?.includes(id)))
      ctx.addIssue({
        code: 'custom',
        path: [v.builtWith ? 'builtWith' : 'builtWithIds'],
        message: 'A technology is either a platform or "built with", not both',
      });
    if (v.faqCtaAvatarSrc && !v.faqCtaAvatarAlt)
      ctx.addIssue({
        code: 'custom',
        path: ['faqCtaAvatarAlt'],
        message: 'Describe the photo for screen readers',
      });
  });

export const createWorkSchema = z.object({
  title: text(255),
  slug: workSlug,
  tagline: optionalText(255),
});
