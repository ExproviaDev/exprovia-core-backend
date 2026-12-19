import { z } from 'zod';
import { CAREER_FORM_FIELD_MAX, CAREER_FORM_FIELDS } from '../db/schema';

/* The application form of a website (dashboard → PATCH / PUT /admin/careers/form/:siteId …). Plain text only. */

const plain = (max: number) => z.string().trim().max(max, `At most ${max} characters`);
const text = (max: number) => plain(max).min(1, 'Fill this in');

export const siteIdParam = z.object({ siteId: z.string().uuid() });

export const formSettingsSchema = z
  .object({
    cvLabel: plain(120),
    cvHint: plain(300),
    successTitle: plain(200),
    successText: plain(600),
    openApplications: z.boolean(),
    hiringEmail: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
      z
        .string()
        .trim()
        .toLowerCase()
        .max(254, 'At most 254 characters')
        .email('Use an email address like jobs@example.com')
        .nullable(),
    ),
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
