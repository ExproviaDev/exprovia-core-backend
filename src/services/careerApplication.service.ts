import { createHash, randomUUID } from 'node:crypto';
import { and, count, eq, gt, isNull, min, sql } from 'drizzle-orm';
import { db } from '../config/db';
import {
  CAREER_CV,
  careerApplicationEvents,
  careerApplications,
  careerJobs,
  careerJobSites,
  type CareerJob,
} from '../db/schema';
import { checkCv, cleanCvName } from '../lib/careerFile';
import { AppError } from '../lib/errors';
import { careerSlug } from '../validators/career.validator';
import { OPEN_APPLICATION, type ApplicationFields } from '../validators/careerApplication.validator';
import { jobOnSite, jobOpenOn, jobTimeOver } from './careerOpen';
import { cvStorage } from './cvStorage.service';
import { ScanUnavailableError, virusScanner } from './virusScan.service';

/*
 * Taking an application (POST /public/careers/applications), in this order:
 *   1. the job: open on this website (the one rule in careerOpen.ts), or an open application on a
 *      website with careers. Anything else is 404 JOB_CLOSED: its message says when the closing day has
 *      passed, and is the same for every other reason (a draft is never given away)
 *   2. the fields against applicationFieldsSchema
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
const longDay = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' });
/** Why this job takes no application, for the applicant (who may have come past the website's own check) */
async function jobClosed(siteId: string, slug: string | undefined, tx: Pick<typeof db, 'select'> = db) {
  const [over] = careerSlug.safeParse(slug).success
    ? await tx
        .select({ closesAt: careerJobs.closesAt })
        .from(careerJobs)
        .where(and(eq(careerJobs.slug, slug!), jobTimeOver, jobOnSite(siteId)))
    : [];
  return new AppError(
    404,
    'JOB_CLOSED',
    over?.closesAt
      ? `The application time for this job is over. It closed on ${longDay.format(new Date(over.closesAt))}.`
      : 'This job is no longer taking applications',
  );
}

type Target = { kind: 'open' } | { kind: 'job'; job: CareerJob };

/** The job an application is for, or null when it takes no applications here */
async function findTarget(
  siteId: string,
  slug: string | undefined,
  tx: Pick<typeof db, 'select'> = db,
  lock = false,
): Promise<Target | null> {
  if (!slug || slug === OPEN_APPLICATION) {
    const [site] = await tx
      .select({ id: careerJobSites.siteId })
      .from(careerJobSites)
      .where(eq(careerJobSites.siteId, siteId))
      .limit(1);
    return site ? { kind: 'open' } : null;
  }
  if (!careerSlug.safeParse(slug).success) return null;
  const q = tx
    .select()
    .from(careerJobs)
    .where(and(eq(careerJobs.slug, slug), jobOpenOn(siteId)));
  const [job] = lock ? await q.for('share', { of: careerJobs }) : await q;
  return job ? { kind: 'job', job } : null;
}

export type IncomingCv = { name: string; bytes: Buffer };

export async function submitApplication(input: {
  siteId: string;
  /** the text fields as sent: the job is checked even when the shape check failed */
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

  // 1. the job (checked again, locked, in the transaction)
  const target = await findTarget(siteId, slug);
  if (!target) throw await jobClosed(siteId, slug);
  const jobId = target.kind === 'job' ? target.job.id : null;

  // 2. every field problem in one answer
  const errors = [...input.fieldErrors];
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
  try {
    return await db.transaction(async (tx) => {
      const locked = await findTarget(siteId, slug, tx, true);
      if (!locked || (locked.kind === 'job' ? locked.job.id : null) !== jobId)
        throw await jobClosed(siteId, slug, tx);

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
          phone: fields.phone ?? null,
          location: fields.location ?? null,
          linkedinUrl: fields.linkedinUrl ?? null,
          portfolioUrl: fields.portfolioUrl ?? null,
          coverLetter: fields.coverLetter ?? null,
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
