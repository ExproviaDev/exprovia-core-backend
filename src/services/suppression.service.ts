import { and, eq, exists, isNotNull, not, sql, type SQL } from 'drizzle-orm';
import { db } from '../config/db';
import { emailSuppressions, leads, type SuppressionReason } from '../db/schema';

/** Never email this address again. A second call keeps the first reason. */
export async function suppress(email: string, reason: SuppressionReason, leadId: string | null = null) {
  await db
    .insert(emailSuppressions)
    .values({ email: email.trim().toLowerCase(), reason, leadId })
    .onConflictDoNothing();
}

/** SQL: this lead's address is on the do-not-email list */
export const isSuppressed = (): SQL =>
  exists(
    db
      .select({ x: sql`1` })
      .from(emailSuppressions)
      .where(eq(emailSuppressions.email, leads.email)),
  );

/** SQL: a promotional email may go to this lead (has an address, ticked the box, not on the list) */
export const canEmail = (): SQL =>
  and(isNotNull(leads.email), eq(leads.marketingConsent, true), not(isSuppressed()))!;
