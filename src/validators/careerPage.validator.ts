import { z } from 'zod';
import { CAREER_FORM_FIELD_MAX, CAREER_FORM_FIELDS, CAREER_PAGE_MAX as M } from '../db/schema';
import { MEDIA_RE } from './caseStudy.validator';
import { lucideIcon } from './common.validator';
import { TONES } from './career.validator';

/*
 * The careers page of a website and its application form settings (dashboard → /admin/careers/page and
 * /admin/careers/form). Plain text only. "" means "not shown": the website leaves that line out.
 */

const blankToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const plain = (max: number) => z.string().trim().max(max, `At most ${max} characters`);
const text = (max: number) => plain(max).min(1, 'Fill this in');
const opt = <T extends z.ZodType>(schema: T) => z.preprocess(blankToNull, schema.nullable().optional());
const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(M.email)
  .email('Use an email address like jobs@example.com');
const media = z
  .string()
  .trim()
  .max(M.url)
  .regex(MEDIA_RE, 'Use an https:// link (Cloudinary) or a site path like /images/careers/team.webp');
const pixels = z.number().int('Use a whole number of pixels').min(1).max(20000);

/** Picture rules of the careers spec: the shape (width:height) within 2%, and at least this big */
export const IMAGE_RULES = {
  gallery: { ratio: [3, 2], min: [1600, 1067], name: '3:2' },
  why: { ratio: [4, 5], min: [1200, 1500], name: '4:5' },
} as const;

/** Why a picture of this width and height does not fit the rule, in plain words; null = it fits */
export function imageProblem(rule: keyof typeof IMAGE_RULES, width: number, height: number) {
  const r = IMAGE_RULES[rule];
  const want = r.ratio[0] / r.ratio[1];
  if (Math.abs(width / height - want) / want > 0.02)
    return `This picture is ${width}×${height}: it must be ${r.name} (for example ${r.min[0]}×${r.min[1]})`;
  if (width < r.min[0] || height < r.min[1])
    return `This picture is ${width}×${height}: it must be at least ${r.min[0]}×${r.min[1]}`;
  return null;
}

// ───────── The page's own fields (PATCH /admin/careers/page/:siteId) ─────────

export const pageSchema = z
  .object({
    seoTitle: plain(M.seoTitle),
    seoDescription: plain(M.seoDescription),
    indexable: z.boolean(),

    heroKickHiring: plain(M.small),
    heroKickNone: plain(M.small),
    heroTitle: plain(M.title),
    heroTitleHighlight: plain(M.small),
    heroText: plain(M.text),
    statsLinkSmall: plain(M.small),
    statsLinkLabel: plain(M.small),

    openingsKick: plain(M.kick),
    openingsTitle: plain(M.title),
    openingsText: plain(M.text),

    openAppEnabled: z.boolean(),
    openAppTitle: plain(M.title),
    openAppText: plain(M.text),
    openAppButtonLabel: plain(M.label),
    openAppEmail: z.union([z.literal(''), email]),

    benefitsKick: plain(M.kick),
    benefitsTitle: plain(M.title),
    benefitsText: plain(M.text),

    whyKick: plain(M.kick),
    whyTitle: plain(M.title),
    whyText: plain(M.text),
    whyImageUrl: opt(media),
    whyImageAlt: plain(M.alt),
    whyImageWidth: opt(pixels),
    whyImageHeight: opt(pixels),
    whyCaptionTitle: plain(M.captionTitle),
    whyCaptionText: plain(M.captionText),

    valuesKick: plain(M.kick),
    valuesTitle: plain(M.title),
    valuesText: plain(M.text),

    processKick: plain(M.kick),
    processTitle: plain(M.title),
    processText: plain(M.text),
    processFinishTitle: plain(M.captionTitle),
    processFinishText: plain(M.captionText),

    faqKick: plain(M.kick),
    faqTitle: plain(M.title),
    faqText: plain(M.text),

    jpAbout: plain(M.heading),
    jpResponsibilities: plain(M.heading),
    jpRequirements: plain(M.heading),
    jpNiceToHave: plain(M.heading),
    jpSkills: plain(M.heading),
    jpOffer: plain(M.heading),
    jpOverview: plain(M.heading),
    jpProcess: plain(M.heading),
    jpOthers: plain(M.heading),

    applyKick: plain(M.kick),
    applyTitle: plain(M.title),
    applyText: plain(M.text),
    applyEmailNote: plain(M.note),

    hiringEmail: opt(email),
    retentionMonths: z
      .number()
      .int('Use a whole number of months')
      .min(1, 'At least 1 month')
      .max(60, 'At most 60 months'),
  })
  .partial()
  .strict();
export type PageInput = z.infer<typeof pageSchema>;

// ───────── The page's lists (PUT /admin/careers/page/:siteId/lists/:list { items }) ─────────

const iconCard = z.object({
  title: text(120),
  text: plain(600).default(''),
  icon: lucideIcon,
  tone: z.enum(TONES).default('p'),
});

const galleryItem = z
  .object({
    imageUrl: media,
    imageAlt: plain(M.alt).default(''),
    imageWidth: opt(pixels),
    imageHeight: opt(pixels),
    chipIcon: opt(lucideIcon),
    chipText: opt(plain(80)),
  })
  .superRefine((g, ctx) => {
    if ((g.imageWidth == null) !== (g.imageHeight == null))
      ctx.addIssue({
        code: 'custom',
        path: ['imageHeight'],
        message: 'Give both the width and the height, or neither',
      });
    else if (g.imageWidth != null && g.imageHeight != null) {
      const problem = imageProblem('gallery', g.imageWidth, g.imageHeight);
      if (problem) ctx.addIssue({ code: 'custom', path: ['imageWidth'], message: problem });
    }
    if (g.chipIcon && !g.chipText)
      ctx.addIssue({
        code: 'custom',
        path: ['chipText'],
        message: 'A chip needs its text, or remove the icon',
      });
    if (g.chipText && !g.chipIcon)
      ctx.addIssue({
        code: 'custom',
        path: ['chipIcon'],
        message: 'A chip needs its icon, or remove the text',
      });
  });

const items = <T extends z.ZodType>(item: T, max: number, noun: string) =>
  z.object({ items: z.array(item).max(max, `At most ${max} ${noun}`) });

export const PAGE_LISTS = [
  'gallery',
  'benefits',
  'reasons',
  'values',
  'process-steps',
  'faqs',
  'checklist',
] as const;
export type PageList = (typeof PAGE_LISTS)[number];
export const pageListParam = z.object({ siteId: z.string().uuid(), list: z.enum(PAGE_LISTS) });

export const PAGE_LIST_BODY = {
  gallery: z.object({
    items: z
      .array(galleryItem)
      .refine((v) => v.length === 0 || v.length === 3, 'The hero has exactly 3 pictures'),
  }),
  benefits: items(iconCard, 12, 'benefits'),
  reasons: items(iconCard, 6, 'reasons'),
  values: items(iconCard, 12, 'values'),
  'process-steps': items(iconCard.extend({ focus: plain(120).default('') }), 10, 'steps'),
  faqs: items(z.object({ question: text(300), answer: text(2000) }), 30, 'questions'),
  checklist: items(
    z.object({ title: text(120), text: plain(600).default(''), icon: lucideIcon }),
    8,
    'items',
  ),
} satisfies Record<PageList, z.ZodType>;
export type PageListItems = { [K in PageList]: z.infer<(typeof PAGE_LIST_BODY)[K]>['items'] };

export const siteIdParam = z.object({ siteId: z.string().uuid() });

// ───────── The application form (PATCH / PUT /admin/careers/form/:siteId …) ─────────

export const formSettingsSchema = z
  .object({
    cvLabel: plain(120),
    cvHint: plain(300),
    successTitle: plain(200),
    successText: plain(600),
  })
  .partial()
  .strict();

const formField = z.object({
  name: z.enum(CAREER_FORM_FIELDS),
  label: text(120),
  placeholder: plain(200).default(''),
  required: z.boolean(),
  enabled: z.boolean(),
  maxLength: z.number().int('Use a whole number').min(1, 'At least 1'),
});

/** All 7 fields, each once, in the order the form shows them */
export const formFieldsSchema = z.object({
  items: z.array(formField).superRefine((list, ctx) => {
    const seen = new Set<string>();
    list.forEach((f, i) => {
      if (seen.has(f.name))
        ctx.addIssue({ code: 'custom', path: [i, 'name'], message: 'Each field only once' });
      seen.add(f.name);
      const max = CAREER_FORM_FIELD_MAX[f.name];
      if (f.maxLength > max)
        ctx.addIssue({ code: 'custom', path: [i, 'maxLength'], message: `At most ${max} for this field` });
      if ((f.name === 'fullName' || f.name === 'email') && !(f.required && f.enabled))
        ctx.addIssue({
          code: 'custom',
          path: [i, 'required'],
          message: 'Full name and email are always on and required',
        });
      else if (f.required && !f.enabled)
        ctx.addIssue({
          code: 'custom',
          path: [i, 'enabled'],
          message: 'A required field must be on the form',
        });
    });
    const missing = CAREER_FORM_FIELDS.filter((n) => !seen.has(n));
    if (missing.length) ctx.addIssue({ code: 'custom', path: [], message: `Missing: ${missing.join(', ')}` });
  }),
});
export type FormFieldInput = z.infer<typeof formField>;

export const consentSchema = z.object({
  text: z.string().trim().min(1, 'Fill this in').max(3000, 'At most 3000 characters'),
});
