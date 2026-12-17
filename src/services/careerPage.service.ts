import { asc, countDistinct, desc, eq, getTableColumns, sql } from 'drizzle-orm';
import { db } from '../config/db';
import {
  CAREER_FORM_FIELD_MAX,
  CAREER_FORM_FIELDS,
  careerApplyChecklist,
  careerConsentVersions,
  careerFormFields,
  careerFormSettings,
  careerJobs,
  careerPageBenefits,
  careerPageFaqs,
  careerPageGallery,
  careerPageProcessSteps,
  careerPageReasons,
  careerPages,
  careerPageValues,
  type CareerFormFieldName,
  type CareerPage,
} from '../db/schema';
import { CAREER_CV } from '../lib/careerCv';
import type { FormFieldInput, PageList, PageListItems } from '../validators/careerPage.validator';
import { jobOpenOn } from './careerOpen';
import { publicQuestions } from './careerJobPage.service';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type DbOrTx = typeof db | Tx;

/*
 * The careers page and the application form of a website: rows → the shapes of the careers spec
 * (GET /public/careers/page, 2.1; GET /public/careers/application-form, 2.5), and the dashboard's lists
 * → rows (each list saved whole, in a transaction, in the order it came).
 */

/** Every list of a website's careers page, in order */
export async function pageLists(siteId: string) {
  const [gallery, benefits, reasons, values, steps, faqs, checklist] = await Promise.all([
    db
      .select()
      .from(careerPageGallery)
      .where(eq(careerPageGallery.siteId, siteId))
      .orderBy(asc(careerPageGallery.position)),
    db
      .select()
      .from(careerPageBenefits)
      .where(eq(careerPageBenefits.siteId, siteId))
      .orderBy(asc(careerPageBenefits.position)),
    db
      .select()
      .from(careerPageReasons)
      .where(eq(careerPageReasons.siteId, siteId))
      .orderBy(asc(careerPageReasons.position)),
    db
      .select()
      .from(careerPageValues)
      .where(eq(careerPageValues.siteId, siteId))
      .orderBy(asc(careerPageValues.position)),
    db
      .select()
      .from(careerPageProcessSteps)
      .where(eq(careerPageProcessSteps.siteId, siteId))
      .orderBy(asc(careerPageProcessSteps.position)),
    db
      .select()
      .from(careerPageFaqs)
      .where(eq(careerPageFaqs.siteId, siteId))
      .orderBy(asc(careerPageFaqs.position)),
    db
      .select()
      .from(careerApplyChecklist)
      .where(eq(careerApplyChecklist.siteId, siteId))
      .orderBy(asc(careerApplyChecklist.position)),
  ]);
  return { gallery, benefits, reasons, values, steps, faqs, checklist };
}

const card = (r: { title: string; text: string; icon: string; tone: string }) => ({
  title: r.title,
  text: r.text,
  icon: r.icon,
  tone: r.tone,
});
const image = (url: string, alt: string, width: number | null, height: number | null) => ({
  url,
  alt,
  width,
  height,
});

/** Open jobs, the departments hiring, and the remote ones: the numbers of the hero's stats card */
export async function careerStats(siteId: string) {
  const [row] = await db
    .select({
      openJobs: sql<number>`count(*)::int`,
      hiringTeams: countDistinct(careerJobs.departmentId),
      remoteJobs: sql<number>`count(*) FILTER (WHERE ${careerJobs.workplace} = 'remote')::int`,
    })
    .from(careerJobs)
    .where(jobOpenOn(siteId));
  return {
    openJobs: Number(row?.openJobs ?? 0),
    hiringTeams: Number(row?.hiringTeams ?? 0),
    remoteJobs: Number(row?.remoteJobs ?? 0),
  };
}

/** GET /public/careers/page: null when this website has no careers page */
export async function publicPage(siteId: string) {
  const [p] = await db.select().from(careerPages).where(eq(careerPages.siteId, siteId));
  if (!p) return null;
  const [l, stats] = await Promise.all([pageLists(siteId), careerStats(siteId)]);
  return {
    seo: { title: p.seoTitle, description: p.seoDescription, indexable: p.indexable },
    hero: {
      kickHiring: p.heroKickHiring,
      kickNone: p.heroKickNone,
      title: p.heroTitle,
      titleHighlight: p.heroTitleHighlight,
      text: p.heroText,
      gallery: l.gallery.map((g) => ({
        image: image(g.imageUrl, g.imageAlt, g.imageWidth, g.imageHeight),
        chip: g.chipIcon && g.chipText ? { icon: g.chipIcon, text: g.chipText } : null,
      })),
      statsLink: { small: p.statsLinkSmall, label: p.statsLinkLabel },
    },
    stats,
    openings: { kick: p.openingsKick, title: p.openingsTitle, text: p.openingsText },
    openApplication: {
      enabled: p.openAppEnabled,
      title: p.openAppTitle,
      text: p.openAppText,
      buttonLabel: p.openAppButtonLabel,
      email: p.openAppEmail || null,
    },
    benefits: {
      kick: p.benefitsKick,
      title: p.benefitsTitle,
      text: p.benefitsText,
      items: l.benefits.map(card),
    },
    why: {
      kick: p.whyKick,
      title: p.whyTitle,
      text: p.whyText,
      image: p.whyImageUrl ? image(p.whyImageUrl, p.whyImageAlt, p.whyImageWidth, p.whyImageHeight) : null,
      caption: { title: p.whyCaptionTitle, text: p.whyCaptionText },
      reasons: l.reasons.map(card),
    },
    values: { kick: p.valuesKick, title: p.valuesTitle, text: p.valuesText, items: l.values.map(card) },
    process: {
      kick: p.processKick,
      title: p.processTitle,
      text: p.processText,
      steps: l.steps.map((s) => ({ ...card(s), focus: s.focus })),
      finish: { title: p.processFinishTitle, text: p.processFinishText },
    },
    faq: {
      kick: p.faqKick,
      title: p.faqTitle,
      text: p.faqText,
      items: l.faqs.map((f) => ({ question: f.question, answer: f.answer })),
    },
    jobPage: {
      sections: {
        about: p.jpAbout,
        responsibilities: p.jpResponsibilities,
        requirements: p.jpRequirements,
        niceToHave: p.jpNiceToHave,
        skills: p.jpSkills,
        offer: p.jpOffer,
        overview: p.jpOverview,
        process: p.jpProcess,
        others: p.jpOthers,
      },
      apply: {
        kick: p.applyKick,
        title: p.applyTitle,
        text: p.applyText,
        checklist: l.checklist.map((c) => ({ title: c.title, text: c.text, icon: c.icon })),
        emailNote: p.applyEmailNote,
      },
    },
  };
}

// ───────── The application form ─────────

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
    success: { title: s.successTitle, text: s.successText },
  };
}

// ───────── Saving (dashboard) ─────────

const ICON_CARD_TABLES = {
  benefits: careerPageBenefits,
  reasons: careerPageReasons,
  values: careerPageValues,
} as const;

/** A website's careers page row exists (an empty one), so its lists always belong to a page */
export async function ensurePage(tx: DbOrTx, siteId: string) {
  await tx.insert(careerPages).values({ siteId }).onConflictDoNothing();
}

/** Replace one list of a website's careers page */
export async function replacePageList<K extends PageList>(
  tx: DbOrTx,
  siteId: string,
  list: K,
  items: PageListItems[K],
) {
  const rows = (items as Record<string, unknown>[]).map((item, position) => ({ ...item, siteId, position }));
  const table =
    list === 'gallery'
      ? careerPageGallery
      : list === 'process-steps'
        ? careerPageProcessSteps
        : list === 'faqs'
          ? careerPageFaqs
          : list === 'checklist'
            ? careerApplyChecklist
            : ICON_CARD_TABLES[list as keyof typeof ICON_CARD_TABLES];
  await tx.delete(table).where(eq(table.siteId, siteId));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each list's rows match its own table (validated)
  if (rows.length) await tx.insert(table).values(rows as any);
}

/** Replace the 7 fields of a website's form (all of them, in this order) */
export async function replaceFormFields(tx: DbOrTx, siteId: string, items: FormFieldInput[]) {
  await tx.delete(careerFormFields).where(eq(careerFormFields.siteId, siteId));
  await tx.insert(careerFormFields).values(items.map((f, position) => ({ ...f, siteId, position })));
}

/** The page as the dashboard edits it: its own fields and every list (the shapes PATCH and PUT take) */
export async function pageForAdmin(siteId: string) {
  const [p] = await db.select().from(careerPages).where(eq(careerPages.siteId, siteId));
  const l = await pageLists(siteId);
  const own = p ?? (await defaultPageRow(siteId));
  const { siteId: _s, updatedAt: _u, updatedBy: _b, ...fields } = own;
  const strip = <T extends { id: string; siteId: string; position: number }>(rows: T[]) =>
    rows.map(({ id: _i, siteId: _x, position: _p, ...rest }) => rest);
  return {
    saved: !!p,
    updatedAt: p?.updatedAt ?? null,
    ...fields,
    lists: {
      gallery: strip(l.gallery),
      benefits: strip(l.benefits),
      reasons: strip(l.reasons),
      values: strip(l.values),
      'process-steps': strip(l.steps),
      faqs: strip(l.faqs),
      checklist: strip(l.checklist),
    },
  };
}

/** What an unsaved page looks like: the column defaults (nothing is written) */
async function defaultPageRow(siteId: string): Promise<CareerPage> {
  const cols = getTableColumns(careerPages);
  const row = Object.fromEntries(
    Object.entries(cols).map(([k, c]) => [k, c.hasDefault ? (c.default as unknown) : null]),
  ) as CareerPage;
  return { ...row, siteId };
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
