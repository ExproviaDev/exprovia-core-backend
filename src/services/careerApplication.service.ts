import { createHash, randomUUID } from 'node:crypto';
import { and, asc, count, eq, gt, inArray, isNull, min, sql } from 'drizzle-orm';
import { db } from '../config/db';
import {
  careerApplicationAnswers,
  careerApplicationEvents,
  careerApplications,
  careerFormSettings,
  careerJobs,
  careerPages,
  careerQuestionOptions,
  careerQuestions,
  type CareerJob,
  type CareerQuestionType,
} from '../db/schema';
import { CAREER_CV } from '../lib/careerCv';
import { checkCv, cleanCvName } from '../lib/careerFile';
import { AppError } from '../lib/errors';
import {
  answersObject,
  OPEN_APPLICATION,
  type AnswerValue,
  type ApplicationFields,
} from '../validators/careerApplication.validator';
import { jobOpenOn } from './careerOpen';
import { currentConsent, formFields } from './careerPage.service';
import { cvStorage } from './cvStorage.service';
import { ScanUnavailableError, virusScanner } from './virusScan.service';

/*
 * Taking an application (POST /public/careers/applications), in this order:
 *   1. the job: open on this website (the one rule in careerOpen.ts), or an open application when the
 *      careers page allows it. Anything else is 404 JOB_CLOSED, the same answer for every reason
 *   2. the fields against the website's form settings, and the answers against the questions
 *   3. the CV: its bytes say what it is, then ClamAV scans it, then it is written to disk
 *   4. one transaction: the job again, locked (FOR SHARE) so HR closing it waits for us or wins;
 *      one lock per email, so two identical requests give one 201 and one 409, and applications to
 *      several jobs at once still count one by one; the 30-day duplicate check, the 3-a-day email limit, the reference number, the rows
 * A CV written to disk is removed again when the transaction refuses.
 */

export const DUPLICATE_DAYS = 30;
export const EMAIL_DAILY_LIMIT = 3;

type FieldError = { path: string; message: string };
const invalid = (details: FieldError[]) =>
  new AppError(400, 'VALIDATION_ERROR', 'Some fields need a fix', details);
const jobClosed = () => new AppError(404, 'JOB_CLOSED', 'This job is no longer taking applications');

type Target = { kind: 'open' } | { kind: 'job'; job: CareerJob };

/** The job an application is for, or null when it takes no applications here */
async function findTarget(
  siteId: string,
  slug: string | undefined,
  tx: Pick<typeof db, 'select'> = db,
  lock = false,
): Promise<Target | null> {
  if (!slug || slug === OPEN_APPLICATION) {
    const [p] = await tx
      .select({ on: careerPages.openAppEnabled })
      .from(careerPages)
      .where(eq(careerPages.siteId, siteId));
    return p?.on ? { kind: 'open' } : null;
  }
  const q = tx
    .select()
    .from(careerJobs)
    .where(and(eq(careerJobs.slug, slug), jobOpenOn(siteId)));
  const [job] = lock ? await q.for('share', { of: careerJobs }) : await q;
  return job ? { kind: 'job', job } : null;
}

type Question = {
  key: string;
  label: string;
  type: CareerQuestionType;
  required: boolean;
  maxLength: number | null;
  options: string[];
};

/** The website's questions first, then the job's own; a key asked twice counts once */
async function questionsFor(siteId: string, jobId: string | null): Promise<Question[]> {
  const owners = [eq(careerQuestions.siteId, siteId), ...(jobId ? [eq(careerQuestions.jobId, jobId)] : [])];
  const rows = await db
    .select()
    .from(careerQuestions)
    .where(sql.join(owners, sql` OR `))
    .orderBy(sql`${careerQuestions.jobId} IS NOT NULL`, asc(careerQuestions.position));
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
  const seen = new Set<string>();
  return rows
    .filter((r) => !seen.has(r.key) && seen.add(r.key))
    .map((r) => ({
      key: r.key,
      label: r.label,
      type: r.type,
      required: r.required,
      maxLength: r.maxLength,
      options: options.filter((o) => o.questionId === r.id).map((o) => o.label),
    }));
}

/** The longest answer when the question sets none */
const ANSWER_MAX: Partial<Record<CareerQuestionType, number>> = { text: 500, textarea: 5000, url: 500 };

type AnswerRow = { position: number; key: string; label: string; type: CareerQuestionType; value: string };

/** Each answer against its question. Unknown keys are dropped; every problem is one error at answers.<key> */
export function checkAnswers(questions: Question[], raw: Record<string, AnswerValue>) {
  const rows: AnswerRow[] = [];
  const errors: FieldError[] = [];
  questions.forEach((q, position) => {
    const path = `answers.${q.key}`;
    const v = raw[q.key];
    const empty = v == null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && !v.length);
    if (empty) {
      if (q.required) errors.push({ path, message: 'Answer this question' });
      return;
    }
    const add = (value: string) => rows.push({ position, key: q.key, label: q.label, type: q.type, value });
    const fail = (message: string) => errors.push({ path, message });
    switch (q.type) {
      case 'text':
      case 'textarea':
      case 'url': {
        if (typeof v !== 'string') return fail('Enter text');
        const text = v.trim();
        const most = q.maxLength ?? ANSWER_MAX[q.type]!;
        if (text.length > most) return fail(`At most ${most} characters`);
        if (q.type === 'url' && !(/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(text) && URL.canParse(text)))
          return fail('Enter a full link (https://…)');
        return add(text);
      }
      case 'number': {
        const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.trim()) : NaN;
        if (!Number.isFinite(n)) return fail('Enter a number');
        return add(String(n));
      }
      case 'yesno': {
        const yes = v === true || v === 'yes' || v === 'true';
        const no = v === false || v === 'no' || v === 'false';
        if (!yes && !no) return fail('Answer yes or no');
        return add(yes ? 'yes' : 'no');
      }
      case 'select':
      case 'radio': {
        if (typeof v !== 'string' || !q.options.includes(v)) return fail('Pick one of the options');
        return add(v);
      }
      case 'checkbox': {
        const picked = typeof v === 'string' ? [v] : Array.isArray(v) ? v : null;
        if (!picked || picked.some((p) => !q.options.includes(p))) return fail('Pick from the options');
        // in the options' own order, each once
        for (const o of q.options) if (picked.includes(o)) add(o);
        return;
      }
    }
  });
  return { rows, errors };
}

type Usual = 'fullName' | 'email' | 'phone' | 'location' | 'linkedinUrl' | 'portfolioUrl' | 'coverLetter';

/**
 * The website's own field settings, on the text as sent: required means required, and the max length.
 * Returns the fields that are on; a field that is off is dropped whatever was sent.
 */
async function checkUsualFields(siteId: string, raw: Record<string, string | undefined>, taken: Set<string>) {
  const settings = await formFields(siteId);
  const errors: FieldError[] = [];
  for (const s of settings) {
    if (!s.enabled || taken.has(s.name)) continue;
    const value = raw[s.name]?.trim();
    if (!value) {
      if (s.required) errors.push({ path: s.name, message: 'Fill this in' });
    } else if (value.length > s.maxLength)
      errors.push({ path: s.name, message: `At most ${s.maxLength} characters` });
  }
  return { on: new Set(settings.filter((s) => s.enabled).map((s) => s.name as Usual)), errors };
}

export type IncomingCv = { name: string; bytes: Buffer };

/** The answers field: a JSON object, else one error at "answers" */
function parseAnswers(text: string | undefined) {
  if (!text) return { raw: {} as Record<string, AnswerValue> };
  try {
    const parsed = answersObject.safeParse(JSON.parse(text));
    if (parsed.success) return { raw: parsed.data };
  } catch {
    /* falls through */
  }
  return { error: { path: 'answers', message: 'The answers could not be read' } };
}

export async function submitApplication(input: {
  siteId: string;
  /** the text fields as sent (for the settings check, which runs even when the shape check failed) */
  raw: Record<string, string | undefined>;
  /** the shape check's result: null when it failed (its errors are in fieldErrors) */
  fields: ApplicationFields | null;
  fieldErrors: FieldError[];
  cv: IncomingCv | null;
  ip: string | null;
  userAgent: string | null;
}): Promise<{ id: string; reference: string }> {
  const { siteId, raw, cv } = input;
  const slug = raw.job?.trim() || undefined;

  const [form] = await db
    .select({ id: careerFormSettings.siteId })
    .from(careerFormSettings)
    .where(eq(careerFormSettings.siteId, siteId));
  if (!form) throw new AppError(404, 'NOT_FOUND', 'This website takes no applications');

  // 1. the job (checked again, locked, in the transaction)
  const target = await findTarget(siteId, slug);
  if (!target) throw jobClosed();
  const jobId = target.kind === 'job' ? target.job.id : null;

  // 2. every field problem in one answer
  const errors = [...input.fieldErrors];
  const usual = await checkUsualFields(siteId, raw, new Set(errors.map((e) => e.path)));
  errors.push(...usual.errors);
  const answers = parseAnswers(raw.answers);
  let answerRows: AnswerRow[] = [];
  if (answers.error) errors.push(answers.error);
  else {
    const checked = checkAnswers(await questionsFor(siteId, jobId), answers.raw);
    answerRows = checked.rows;
    errors.push(...checked.errors);
  }
  if (!cv) errors.push({ path: 'cv', message: 'Attach your CV' });
  const fields = input.fields;
  if (errors.length || !cv || !fields) throw invalid(errors);

  // 3. the CV
  if (cv.bytes.length > CAREER_CV.maxBytes)
    throw new AppError(413, 'INVALID_FILE', 'The CV is larger than 5 MB', [
      { path: 'cv', message: 'At most 5 MB' },
    ]);
  const file = checkCv(cv.bytes);
  if (!file.ok) throw new AppError(415, 'INVALID_FILE', file.reason, [{ path: 'cv', message: file.reason }]);
  const storage = cvStorage();
  const scanner = virusScanner();
  if (!storage || !scanner) {
    console.error('[careers] CV storage or virus scan is not set up: application refused');
    throw unavailable();
  }
  try {
    const scan = await scanner.scan(cv.bytes);
    if (!scan.clean) {
      console.warn('[careers] CV refused by the virus scan:', scan.virus);
      const reason = 'This file did not pass the virus check';
      throw new AppError(415, 'INVALID_FILE', reason, [{ path: 'cv', message: reason }]);
    }
  } catch (e) {
    if (e instanceof ScanUnavailableError) {
      console.error('[careers] virus scan failed:', e.message);
      throw unavailable();
    }
    throw e;
  }
  const key = `cv/${randomUUID()}.${file.type}`;
  await storage.put(key, cv.bytes);

  // 4. the transaction
  const email = fields.email;
  const emailKey = email.trim().toLowerCase();
  const consent = await currentConsent(siteId);
  try {
    return await db.transaction(async (tx) => {
      const locked = await findTarget(siteId, slug, tx, true);
      if (!locked || (locked.kind === 'job' ? locked.job.id : null) !== jobId) throw jobClosed();

      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`career:${emailKey}`}, 0))`);
      const sameJob = jobId
        ? eq(careerApplications.jobId, jobId)
        : and(isNull(careerApplications.jobId), eq(careerApplications.siteId, siteId));
      const [dup] = await tx
        .select({ n: count() })
        .from(careerApplications)
        .where(
          and(
            eq(careerApplications.emailKey, emailKey),
            sameJob,
            gt(careerApplications.createdAt, sql`now() - make_interval(days => ${DUPLICATE_DAYS})`),
          ),
        );
      if (dup!.n > 0)
        throw new AppError(
          409,
          'DUPLICATE_APPLICATION',
          jobId ? 'You have already applied for this job' : 'You have already sent an open application',
        );
      const [today] = await tx
        .select({ n: count(), first: min(careerApplications.createdAt) })
        .from(careerApplications)
        .where(
          and(
            eq(careerApplications.emailKey, emailKey),
            gt(careerApplications.createdAt, sql`now() - interval '24 hours'`),
          ),
        );
      if (today!.n >= EMAIL_DAILY_LIMIT) {
        const first = new Date(today!.first!);
        const retryAfter = Math.max(1, Math.ceil((first.getTime() + 86_400_000 - Date.now()) / 1000));
        throw new AppError(429, 'RATE_LIMITED', 'Too many applications from this email today', {
          retryAfter,
        });
      }

      const year = new Date().getUTCFullYear();
      const counter = await tx.execute<{ last_value: string | number }>(
        sql`INSERT INTO career_reference_counters (year, last_value) VALUES (${year}, 1)
            ON CONFLICT (year) DO UPDATE SET last_value = career_reference_counters.last_value + 1
            RETURNING last_value`,
      );
      const reference = `EXP-${year}-${String(Number(counter[0]!.last_value)).padStart(5, '0')}`;

      const v = (name: Usual) => (usual.on.has(name) ? (fields[name] ?? null) : null);
      const [row] = await tx
        .insert(careerApplications)
        .values({
          reference,
          siteId,
          kind: target.kind,
          jobId,
          jobTitleAtApply: target.kind === 'job' ? target.job.title : null,
          jobSlugAtApply: target.kind === 'job' ? target.job.slug : null,
          fullName: fields.fullName,
          email,
          emailKey,
          phone: v('phone'),
          location: v('location'),
          linkedinUrl: v('linkedinUrl'),
          portfolioUrl: v('portfolioUrl'),
          coverLetter: v('coverLetter'),
          consentVersionId: consent?.id ?? null,
          consentAt: new Date(),
          cvStorageKey: key,
          cvOriginalName: cleanCvName(cv.name, file.type),
          cvMime: file.mime,
          cvSize: cv.bytes.length,
          cvSha256: createHash('sha256').update(cv.bytes).digest('hex'),
          ipAddress: input.ip?.slice(0, 64) ?? null,
          userAgent: input.userAgent?.slice(0, 500) ?? null,
        })
        .returning({ id: careerApplications.id });
      if (answerRows.length)
        await tx.insert(careerApplicationAnswers).values(
          answerRows.map((a) => ({
            applicationId: row!.id,
            position: a.position,
            questionKey: a.key,
            questionLabel: a.label,
            questionType: a.type,
            value: a.value,
          })),
        );
      await tx.insert(careerApplicationEvents).values({ applicationId: row!.id, kind: 'created' });
      return { id: row!.id, reference };
    });
  } catch (e) {
    await storage
      .remove(key)
      .catch((err) => console.error('[careers] could not remove a refused CV', key, err));
    throw e;
  }
}

const unavailable = () =>
  new AppError(503, 'SERVICE_UNAVAILABLE', 'Applications cannot be taken right now. Please try again later.');
