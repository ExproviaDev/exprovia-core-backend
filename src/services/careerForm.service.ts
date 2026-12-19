import { asc, desc, eq, sql } from 'drizzle-orm';
import { db } from '../config/db';
import {
  CAREER_FORM_FIELD_MAX,
  CAREER_FORM_FIELDS,
  careerConsentVersions,
  careerFormFields,
  careerFormSettings,
  type CareerFormFieldName,
} from '../db/schema';
import { CAREER_CV } from '../lib/careerCv';
import type { FormFieldInput } from '../validators/careerForm.validator';
import { publicQuestions } from './careerJobPage.service';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type DbOrTx = typeof db | Tx;

/*
 * The application form of a website: rows → the shape of GET /public/careers/application-form, and the
 * dashboard's form → rows.
 */

/** The 7 usual fields as a new website starts with them */
export const DEFAULT_FORM_FIELDS: FormFieldInput[] = [
  {
    name: 'fullName',
    label: 'Full name',
    placeholder: 'Jane Doe',
    required: true,
    enabled: true,
    maxLength: 255,
  },
  {
    name: 'email',
    label: 'Email',
    placeholder: 'jane@example.com',
    required: true,
    enabled: true,
    maxLength: 254,
  },
  {
    name: 'phone',
    label: 'Phone',
    placeholder: '+1 555 123 4567',
    required: false,
    enabled: true,
    maxLength: 30,
  },
  {
    name: 'location',
    label: 'Where you live',
    placeholder: 'City, country',
    required: false,
    enabled: true,
    maxLength: 255,
  },
  {
    name: 'linkedinUrl',
    label: 'LinkedIn',
    placeholder: 'https://linkedin.com/in/…',
    required: false,
    enabled: true,
    maxLength: 500,
  },
  {
    name: 'portfolioUrl',
    label: 'Portfolio or GitHub',
    placeholder: 'https://…',
    required: false,
    enabled: true,
    maxLength: 500,
  },
  {
    name: 'coverLetter',
    label: 'Cover letter',
    placeholder: 'Tell us why you would like to join',
    required: false,
    enabled: true,
    maxLength: 5000,
  },
];

/** The 7 fields of a website's form, in order; the defaults until HR saves them */
export async function formFields(siteId: string): Promise<FormFieldInput[]> {
  const rows = await db
    .select()
    .from(careerFormFields)
    .where(eq(careerFormFields.siteId, siteId))
    .orderBy(asc(careerFormFields.position));
  if (rows.length !== CAREER_FORM_FIELDS.length) return DEFAULT_FORM_FIELDS;
  return rows.map((r) => ({
    name: r.name as CareerFormFieldName,
    label: r.label,
    placeholder: r.placeholder,
    required: r.required,
    enabled: r.enabled,
    maxLength: Math.min(r.maxLength, CAREER_FORM_FIELD_MAX[r.name as CareerFormFieldName]),
  }));
}

/** The consent text applicants agree to now: the highest version; null = none yet */
export async function currentConsent(siteId: string) {
  const [row] = await db
    .select()
    .from(careerConsentVersions)
    .where(eq(careerConsentVersions.siteId, siteId))
    .orderBy(desc(careerConsentVersions.version))
    .limit(1);
  return row ?? null;
}

/** GET /public/careers/application-form: null when this website has no form */
export async function publicForm(siteId: string) {
  const [s] = await db.select().from(careerFormSettings).where(eq(careerFormSettings.siteId, siteId));
  if (!s) return null;
  const [fields, questions, consent] = await Promise.all([
    formFields(siteId),
    publicQuestions({ siteId }),
    currentConsent(siteId),
  ]);
  return {
    fields,
    questions,
    cv: {
      label: s.cvLabel,
      required: CAREER_CV.required,
      maxBytes: CAREER_CV.maxBytes,
      types: [...CAREER_CV.types],
      hint: s.cvHint,
    },
    consent: consent ? { text: consent.text, version: consent.version } : null,
    openApplications: s.openApplications,
    success: { title: s.successTitle, text: s.successText },
  };
}

// ───────── Saving (dashboard) ─────────

/** Replace the 7 fields of a website's form (all of them, in this order) */
export async function replaceFormFields(tx: DbOrTx, siteId: string, items: FormFieldInput[]) {
  await tx.delete(careerFormFields).where(eq(careerFormFields.siteId, siteId));
  await tx.insert(careerFormFields).values(items.map((f, position) => ({ ...f, siteId, position })));
}

/** The form as the dashboard edits it */
export async function formForAdmin(siteId: string) {
  const [s] = await db.select().from(careerFormSettings).where(eq(careerFormSettings.siteId, siteId));
  const [fields, history] = await Promise.all([formFields(siteId), consentHistory(siteId)]);
  return {
    saved: !!s,
    cvLabel: s?.cvLabel ?? '',
    cvHint: s?.cvHint ?? '',
    successTitle: s?.successTitle ?? '',
    successText: s?.successText ?? '',
    openApplications: s?.openApplications ?? false,
    hiringEmail: s?.hiringEmail ?? null,
    cv: { required: CAREER_CV.required, maxBytes: CAREER_CV.maxBytes, types: [...CAREER_CV.types] },
    fields,
    consent: history[0] ?? null,
    consentHistory: history,
  };
}

/** Every consent version of a website, newest first */
export async function consentHistory(siteId: string) {
  return db
    .select({
      id: careerConsentVersions.id,
      version: careerConsentVersions.version,
      text: careerConsentVersions.text,
      createdAt: careerConsentVersions.createdAt,
    })
    .from(careerConsentVersions)
    .where(eq(careerConsentVersions.siteId, siteId))
    .orderBy(desc(careerConsentVersions.version));
}

/** Add a consent version (the next number); a race between two saves fails on the unique key */
export async function addConsentVersion(siteId: string, text: string, userId: string | null) {
  return db.transaction(async (tx) => {
    const [last] = await tx
      .select({ v: sql<number>`coalesce(max(${careerConsentVersions.version}), 0)` })
      .from(careerConsentVersions)
      .where(eq(careerConsentVersions.siteId, siteId));
    const [row] = await tx
      .insert(careerConsentVersions)
      .values({ siteId, text, version: Number(last?.v ?? 0) + 1, createdBy: userId })
      .returning();
    return row!;
  });
}
