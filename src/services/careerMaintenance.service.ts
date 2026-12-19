import { and, eq, inArray, lt } from 'drizzle-orm';
import { db } from '../config/db';
import {
  careerApplicationEmailFiles,
  careerApplicationEmails,
  careerApplications,
  careerJobs,
} from '../db/schema';
import { utcToday } from './careerOpen';
import { careerJobTarget, refreshCareers } from './careerRevalidation';
import { cvStorage } from './cvStorage.service';

/*
 * The careers jobs that run by themselves (index.ts): closing jobs past their day, and removing
 * CV files no application owns. Each is safe to run twice at once. Nothing deletes an application by
 * itself: they are kept until someone in HR deletes one in the inbox.
 */

/** A file this new may belong to an application that is being saved right now */
const ORPHAN_MIN_AGE_MS = 3600_000;
const BATCH = 200;

/** Published jobs past their closing day → closed (reason: expired) */
export async function closeExpired() {
  const rows = await db
    .update(careerJobs)
    .set({ status: 'closed', closedReason: 'expired', closedAt: new Date() })
    .where(and(eq(careerJobs.status, 'published'), lt(careerJobs.closesAt, utcToday)))
    .returning({ id: careerJobs.id, slug: careerJobs.slug });
  if (rows.length)
    await refreshCareers(
      'career-job.expired',
      await careerJobTarget(
        rows.map((r) => r.id),
        true,
      ),
    );
  return rows;
}

/**
 * Deletes one application, its CV and the files sent with its emails: the files first, so a failure leaves the row (and the way to try
 * again) instead of a CV nobody can find. Throws when the file cannot be removed.
 */
export async function deleteApplication(a: { id: string; cvStorageKey: string }) {
  const storage = cvStorage();
  if (!storage) throw new Error('CV storage is not set up');
  const sent = await db
    .select({ key: careerApplicationEmailFiles.storageKey })
    .from(careerApplicationEmailFiles)
    .innerJoin(careerApplicationEmails, eq(careerApplicationEmails.id, careerApplicationEmailFiles.emailId))
    .where(eq(careerApplicationEmails.applicationId, a.id));
  for (const { key } of sent) await storage.remove(key);
  await storage.remove(a.cvStorageKey);
  // history, notes and emails go with it (cascade)
  await db.delete(careerApplications).where(eq(careerApplications.id, a.id));
}

/** CVs and email files no row has (the server stopped between writing the file and saving the row) */
export async function sweepOrphanCvs() {
  const storage = cvStorage();
  if (!storage) return 0;
  const before = Date.now() - ORPHAN_MIN_AGE_MS;
  const old = (await storage.list()).filter((f) => f.writtenAt.getTime() < before).map((f) => f.key);
  let removed = 0;
  for (let i = 0; i < old.length; i += BATCH) {
    const keys = old.slice(i, i + BATCH);
    const rows = await Promise.all([
      db
        .select({ key: careerApplications.cvStorageKey })
        .from(careerApplications)
        .where(inArray(careerApplications.cvStorageKey, keys)),
      db
        .select({ key: careerApplicationEmailFiles.storageKey })
        .from(careerApplicationEmailFiles)
        .where(inArray(careerApplicationEmailFiles.storageKey, keys)),
    ]);
    const owned = new Set(rows.flat().map((r) => r.key));
    for (const key of keys) {
      if (owned.has(key)) continue;
      await storage.remove(key);
      removed++;
    }
  }
  if (removed) console.info(`[careers] removed ${removed} files no application owns`);
  return removed;
}
