import { asc, eq, inArray } from 'drizzle-orm';
import { db } from '../config/db';
import {
  careerJobAbout,
  careerJobNiceToHave,
  careerJobRemoteCountries,
  careerJobRequirements,
  careerJobResponsibilities,
  careerJobs,
  careerJobSites,
  careerJobSkills,
  careerQuestionOptions,
  careerQuestions,
} from '../db/schema';
import type { JobLineList, QuestionInput } from '../validators/career.validator';

/*
 * Dashboard form → rows. Every list is saved whole: inside one transaction the old rows go and the new
 * ones come in the array's order (position = index). Child rows have no id the dashboard keeps.
 */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type DbOrTx = typeof db | Tx;

const TEXT_TABLES = {
  about: careerJobAbout,
  responsibilities: careerJobResponsibilities,
  requirements: careerJobRequirements,
  'nice-to-have': careerJobNiceToHave,
  skills: careerJobSkills,
} as const;

/** Replace one list of a job */
export async function replaceJobLines(tx: DbOrTx, jobId: string, list: JobLineList, items: string[]) {
  const table = TEXT_TABLES[list];
  await tx.delete(table).where(eq(table.jobId, jobId));
  if (items.length) await tx.insert(table).values(items.map((text, position) => ({ jobId, position, text })));
}

/** Replace the countries a remote job is open to */
export async function replaceRemoteCountries(tx: DbOrTx, jobId: string, countries: string[]) {
  await tx.delete(careerJobRemoteCountries).where(eq(careerJobRemoteCountries.jobId, jobId));
  if (countries.length)
    await tx
      .insert(careerJobRemoteCountries)
      .values(countries.map((country, position) => ({ jobId, position, country })));
}

/** Replace the extra questions of a job, or of a website's application form */
export async function replaceQuestions(
  tx: DbOrTx,
  owner: { jobId: string } | { siteId: string },
  items: QuestionInput[],
) {
  const mine =
    'jobId' in owner ? eq(careerQuestions.jobId, owner.jobId) : eq(careerQuestions.siteId, owner.siteId);
  await tx.delete(careerQuestions).where(mine); // options go with them (cascade)
  if (!items.length) return;
  const rows = await tx
    .insert(careerQuestions)
    .values(
      items.map((q, position) => ({
        ...owner,
        position,
        key: q.key,
        label: q.label,
        type: q.type,
        required: q.required,
        maxLength: q.maxLength ?? null,
      })),
    )
    .returning({ id: careerQuestions.id, position: careerQuestions.position });
  const options = rows.flatMap((r) =>
    items[r.position]!.options.map((label, position) => ({ questionId: r.id, position, label })),
  );
  if (options.length) await tx.insert(careerQuestionOptions).values(options);
}

/** A job's lists and questions as the dashboard edits them */
export async function jobListsForAdmin(jobId: string) {
  const lines = async (table: (typeof TEXT_TABLES)[keyof typeof TEXT_TABLES]) =>
    (
      await db
        .select({ text: table.text })
        .from(table)
        .where(eq(table.jobId, jobId))
        .orderBy(asc(table.position))
    ).map((r) => r.text);
  const [about, responsibilities, requirements, niceToHave, skills, countries, questions, sites] =
    await Promise.all([
      lines(careerJobAbout),
      lines(careerJobResponsibilities),
      lines(careerJobRequirements),
      lines(careerJobNiceToHave),
      lines(careerJobSkills),
      db
        .select({ country: careerJobRemoteCountries.country })
        .from(careerJobRemoteCountries)
        .where(eq(careerJobRemoteCountries.jobId, jobId))
        .orderBy(asc(careerJobRemoteCountries.position)),
      questionsForAdmin({ jobId }),
      db
        .select({ siteId: careerJobSites.siteId })
        .from(careerJobSites)
        .where(eq(careerJobSites.jobId, jobId))
        .orderBy(asc(careerJobSites.siteId)),
    ]);
  return {
    about,
    responsibilities,
    requirements,
    niceToHave,
    skills,
    remoteCountries: countries.map((c) => c.country),
    questions,
    siteIds: sites.map((s) => s.siteId),
  };
}

/** Questions as the dashboard edits them (the same shape PUT …/questions takes) */
export async function questionsForAdmin(owner: { jobId: string } | { siteId: string }) {
  const rows = await db
    .select()
    .from(careerQuestions)
    .where(
      'jobId' in owner ? eq(careerQuestions.jobId, owner.jobId) : eq(careerQuestions.siteId, owner.siteId),
    )
    .orderBy(asc(careerQuestions.position));
  const options = rows.length
    ? await db
        .select()
        .from(careerQuestionOptions)
        .where(
          inArray(
            careerQuestionOptions.questionId,
            rows.map((r) => r.id),
          ),
        )
        .orderBy(asc(careerQuestionOptions.position))
    : [];
  return rows.map((q) => ({
    key: q.key,
    label: q.label,
    type: q.type,
    required: q.required,
    maxLength: q.maxLength,
    options: options.filter((o) => o.questionId === q.id).map((o) => o.label),
  }));
}

/**
 * Copy a job as a new draft: every field, list and question, under a new slug and title. Its websites,
 * dates and status are not copied: HR checks it before it goes live.
 */
export async function duplicateJob(id: string, slug: string, title: string, userId: string) {
  const [src] = await db.select().from(careerJobs).where(eq(careerJobs.id, id));
  if (!src) return null;
  const lists = await jobListsForAdmin(id);
  return db.transaction(async (tx) => {
    const {
      id: _id,
      createdAt: _c,
      updatedAt: _u,
      publishedAt: _p,
      closedAt: _cl,
      closedReason: _r,
      postedAt: _pa,
      closesAt: _ca,
      status: _s,
      ...fields
    } = src;
    const [copy] = await tx
      .insert(careerJobs)
      .values({ ...fields, slug, title, status: 'draft', createdBy: userId, updatedBy: userId })
      .returning();
    await replaceJobLines(tx, copy!.id, 'about', lists.about);
    await replaceJobLines(tx, copy!.id, 'responsibilities', lists.responsibilities);
    await replaceJobLines(tx, copy!.id, 'requirements', lists.requirements);
    await replaceJobLines(tx, copy!.id, 'nice-to-have', lists.niceToHave);
    await replaceJobLines(tx, copy!.id, 'skills', lists.skills);
    await replaceRemoteCountries(tx, copy!.id, lists.remoteCountries);
    await replaceQuestions(
      tx,
      { jobId: copy!.id },
      lists.questions.map((q) => ({ ...q, maxLength: q.maxLength ?? undefined })),
    );
    return copy!;
  });
}
