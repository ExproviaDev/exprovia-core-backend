import { z } from 'zod';
import { paginationQuery } from '../lib/pagination';
import { lucideIcon } from './common.validator';
import { SERVICE_STATUSES } from '../db/schema';

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z.preprocess((v) => (v === '' ? null : v), z.string().trim().max(max).nullable().optional());
const media = z
  .string()
  .trim()
  .regex(/^(\/(?!\/)|https:\/\/)/)
  .max(2000);
const optionalMedia = z.preprocess((v) => (v === '' ? null : v), media.nullable().optional());
const optionalLiveUrl = z.preprocess(
  (v) => (v === '' ? null : v),
  z
    .string()
    .trim()
    .regex(/^https:\/\/\S+$/)
    .max(2000)
    .nullable()
    .optional(),
);
const optionalHref = z.preprocess(
  (v) => (v === '' ? null : v),
  z
    .string()
    .trim()
    .regex(/^(#[A-Za-z][\w-]*|\/(?!\/)\S*|https:\/\/\S+)$/)
    .max(2000)
    .nullable()
    .optional(),
);
const entry = z.object({ value: text(80), label: text(255), detail: optionalText(5000) });
const pair = z.object({ label: text(255), value: text(255) });

export const workListQuery = paginationQuery.extend({
  q: z.string().trim().max(255).optional(),
  status: z.enum(SERVICE_STATUSES).optional(),
  categoryId: z.string().uuid().optional(),
  featured: z.enum(['true', 'false']).optional(),
});

const workCategoryFields = {
  slug: z
    .string()
    .trim()
    .min(2)
    .regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and single hyphens')
    .max(100),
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

// PATCH body: only the keys a tab sends. No .default() here: zod keeps defaults in .partial(),
// so a default would overwrite (and for lists, delete) every field the tab did not send.
export const workInputSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(2)
    .regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and single hyphens')
    .max(160),
  client: text(255),
  sector: text(255),
  tone: z.enum(['p', 's', 't']),
  headline: text(255),
  summary: text(2000),
  visualKind: z.enum(['image', 'mockup', 'video']),
  visualSrc: optionalMedia,
  visualAlt: optionalText(1000),
  mockup: optionalText(50),
  overlayTitle: text(255),
  overlayText: text(1000),
  featured: z.boolean(),
  hasPage: z.boolean(),
  storyLabel: optionalText(150),
  storyHref: optionalHref,
  sortOrder: z.number().int().min(0),
  seoTitle: optionalText(255),
  seoDescription: optionalText(1000),
  heroEyebrow: optionalText(255),
  heroIntro: optionalText(5000),
  heroCoverSrc: optionalMedia,
  heroCoverAlt: optionalText(1000),
  liveUrl: optionalLiveUrl,
  resultsNote: optionalText(2000),
  challenge: optionalText(10000),
  solution: optionalText(10000),
  outcome: optionalText(10000),
  testimonialQuote: optionalText(5000),
  testimonialName: optionalText(255),
  testimonialRole: optionalText(255),
  testimonialAvatarSrc: optionalMedia,
  testimonialAvatarAlt: optionalText(1000),
  ctaLabel: optionalText(255),
  ctaHref: optionalHref,
  updatedOn: z.preprocess((value) => (value === '' ? null : value), z.string().date().nullable().optional()),
  categoryIds: z.array(z.string().uuid()).min(1).max(1, 'Choose exactly one Work category'),
  tags: z.array(text(80)).max(30),
  results: z.array(entry).max(12),
  stack: z.array(text(100)).max(30),
  facts: z.array(pair).max(20),
  services: z.array(text(120)).max(30),
  highlights: z.array(z.object({ icon: lucideIcon, title: text(255), description: text(5000) })).max(12),
  gallery: z.array(z.object({ src: media, alt: text(1000), caption: optionalText(1000) })).max(30),
  process: z
    .array(z.object({ title: text(255), description: text(5000), duration: optionalText(100) }))
    .max(20),
  techStack: z.array(z.object({ group: text(120), items: z.array(text(120)).max(30) })).max(20),
  relatedIds: z.array(z.string().uuid()).max(12),
  sectionHeadings: z
    .array(
      z.object({
        key: z.enum(['overview', 'results', 'highlights', 'gallery', 'process', 'tech_stack', 'related']),
        eyebrow: optionalText(255),
        heading: optionalText(255),
        intro: optionalText(5000),
      }),
    )
    // one heading per section: overview, results, highlights, gallery, process, tech_stack, related
    .max(7)
    .refine(
      (list) => new Set(list.map((s) => s.key)).size === list.length,
      'Each section can appear only once',
    ),
});

export const createWorkSchema = z.object({
  name: text(255),
  slug: z
    .string()
    .trim()
    .min(2)
    .regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and single hyphens')
    .max(160),
  categoryId: z.string().uuid(),
  summary: text(2000),
});
export const updateWorkSchema = workInputSchema
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Send at least one field');
