import { asc, eq, inArray } from 'drizzle-orm';
import { db } from '../config/db';
import {
  careerDepartments,
  careerJobAbout,
  careerJobNiceToHave,
  careerJobRemoteCountries,
  careerJobRequirements,
  careerJobResponsibilities,
  careerJobSkills,
  careerQuestionOptions,
  careerQuestions,
  CAREER_CHOICE_TYPES,
  type CareerJob,
} from '../db/schema';
import { EMPLOYMENT_LABEL, WORKPLACE_LABEL } from '../validators/career.validator';

/*
 * Rows → the website's shape (the careers spec, 2.3 and 2.4). A card carries every field of the job page
 * except about, responsibilities, requirements, niceToHave, questions and seo.
 */

type Line = { jobId: string; position: number; text: string };
const byJob = <T extends { jobId: string }>(rows: T[]) => {
  const map = new Map<string, T[]>();
  for (const r of rows) map.set(r.jobId, [...(map.get(r.jobId) ?? []), r]);
  return map;
};
const texts = (map: Map<string, Line[]>, id: string) => (map.get(id) ?? []).map((l) => l.text);

async function linesOf(table: typeof careerJobAbout | typeof careerJobSkills, ids: string[]) {
  if (!ids.length) return new Map<string, Line[]>();
  const rows = await db
    .select({ jobId: table.jobId, position: table.position, text: table.text })
    .from(table)
    .where(inArray(table.jobId, ids))
    .orderBy(asc(table.jobId), asc(table.position));
  return byJob(rows);
}

/** The card lists of these jobs: skills and remote countries, plus each department's id (slug) */
export async function cardLists(ids: string[]) {
  const [skills, countries, departments] = await Promise.all([
    linesOf(careerJobSkills, ids),
    ids.length
      ? db
          .select({
            jobId: careerJobRemoteCountries.jobId,
            position: careerJobRemoteCountries.position,
            text: careerJobRemoteCountries.country,
          })
          .from(careerJobRemoteCountries)
          .where(inArray(careerJobRemoteCountries.jobId, ids))
          .orderBy(asc(careerJobRemoteCountries.jobId), asc(careerJobRemoteCountries.position))
          .then(byJob)
      : new Map<string, Line[]>(),
    db.select({ id: careerDepartments.id, slug: careerDepartments.slug }).from(careerDepartments),
  ]);
  return { skills, countries, departmentSlug: new Map(departments.map((d) => [d.id, d.slug])) };
}
export type CardLists = Awaited<ReturnType<typeof cardLists>>;

/** One job board card */
export function jobCard(j: CareerJob, lists: CardLists) {
  const hasBase =
    j.baseSalaryCurrency && j.baseSalaryMin != null && j.baseSalaryMax != null && j.baseSalaryUnit;
  const hasPlace = j.jobCity || j.jobRegion || j.jobCountry;
  return {
    slug: j.slug,
    title: j.title,
    department: lists.departmentSlug.get(j.departmentId) ?? '',
    location: j.location,
    workplace: WORKPLACE_LABEL[j.workplace],
    employment: EMPLOYMENT_LABEL[j.employment],
    level: j.level,
    experience: j.experience,
    salary: j.salary,
    baseSalary: hasBase
      ? {
          currency: j.baseSalaryCurrency!,
          min: j.baseSalaryMin!,
          max: j.baseSalaryMax!,
          unit: j.baseSalaryUnit!,
        }
      : null,
    jobLocation: hasPlace ? { city: j.jobCity, region: j.jobRegion, country: j.jobCountry } : null,
    remoteCountries: texts(lists.countries, j.id),
    postedAt: j.postedAt ?? (j.publishedAt ?? j.createdAt).toISOString().slice(0, 10),
    closesAt: j.closesAt,
    urgent: j.urgent,
    summary: j.summary,
    skills: texts(lists.skills, j.id),
  };
}
export type JobCard = ReturnType<typeof jobCard>;

/** The application form's extra questions, in order: options only on select, radio and checkbox */
export async function publicQuestions(owner: { jobId: string } | { siteId: string }) {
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
    id: q.key,
    label: q.label,
    type: q.type,
    required: q.required,
    ...(CAREER_CHOICE_TYPES.includes(q.type)
      ? { options: options.filter((o) => o.questionId === q.id).map((o) => o.label) }
      : {}),
    ...(q.maxLength != null ? { maxLength: q.maxLength } : {}),
  }));
}
export type PublicQuestion = Awaited<ReturnType<typeof publicQuestions>>[number];

/** The job page (2.4) */
export async function jobDetail(j: CareerJob) {
  const ids = [j.id];
  const [lists, about, responsibilities, requirements, niceToHave, questions] = await Promise.all([
    cardLists(ids),
    linesOf(careerJobAbout, ids),
    linesOf(careerJobResponsibilities, ids),
    linesOf(careerJobRequirements, ids),
    linesOf(careerJobNiceToHave, ids),
    publicQuestions({ jobId: j.id }),
  ]);
  return {
    ...jobCard(j, lists),
    about: texts(about, j.id),
    responsibilities: texts(responsibilities, j.id),
    requirements: texts(requirements, j.id),
    niceToHave: texts(niceToHave, j.id),
    questions,
    seo: { title: j.seoTitle ?? j.title, description: j.seoDescription ?? j.summary },
  };
}
