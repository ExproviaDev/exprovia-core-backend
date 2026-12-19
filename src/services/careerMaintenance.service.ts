import { and, eq, inArray, lt } from 'drizzle-orm';
import { db } from '../config/db';
import { careerApplications, careerJobs } from '../db/schema';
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
 * Deletes one application and its CV: the file first, so a failure leaves the row (and the way to try
 * again) instead of a CV nobody can find. Throws when the file cannot be removed.
 */
export async function deleteApplication(a: { id: string; cvStorageKey: string }) {
  const storage = cvStorage();
  if (!storage) throw new Error('CV storage is not set up');
  await storage.remove(a.cvStorageKey);
  // answers, history, notes and emails go with it (cascade)
  await db.delete(careerApplications).where(eq(careerApplications.id, a.id));
}

/** CV files without an application (the server stopped between writing the file and saving the row) */
export async function sweepOrphanCvs() {
  const storage = cvStorage();
  if (!storage) return 0;
  const before = Date.now() - ORPHAN_MIN_AGE_MS;
  const old = (await storage.list()).filter((f) => f.writtenAt.getTime() < before).map((f) => f.key);
  let removed = 0;
  for (let i = 0; i < old.length; i += BATCH) {
    const keys = old.slice(i, i + BATCH);
    const owned = new Set(
      (
        await db
          .select({ key: careerApplications.cvStorageKey })
          .from(careerApplications)
          .where(inArray(careerApplications.cvStorageKey, keys))
      ).map((r) => r.key),
    );
    for (const key of keys) {
      if (owned.has(key)) continue;
      await storage.remove(key);
      removed++;
    }
  }
  if (removed) console.info(`[careers] removed ${removed} CV files no application owns`);
  return removed;
}
