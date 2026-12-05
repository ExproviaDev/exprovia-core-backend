import { pgTable, varchar, uuid } from 'drizzle-orm/pg-core';
import { createdAt } from './_shared';
import { leads } from './leads';

export const SUPPRESSION_REASONS = ['UNSUBSCRIBED', 'BOUNCED', 'COMPLAINED', 'MANUAL'] as const;
export type SuppressionReason = (typeof SUPPRESSION_REASONS)[number];

/**
 * Addresses that must never get a promotional email again. Keyed by the address, not the lead:
 * the same person can fill the form on two websites.
 */
export const emailSuppressions = pgTable('email_suppressions', {
  email: varchar('email', { length: 255 }).primaryKey(), // always lower case
  reason: varchar('reason', { length: 30 }).$type<SuppressionReason>().notNull(),
  // the lead whose link or email caused it (null for a manual entry)
  leadId: uuid('lead_id').references(() => leads.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
});

export type EmailSuppression = typeof emailSuppressions.$inferSelect;
