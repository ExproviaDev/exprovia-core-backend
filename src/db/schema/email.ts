import { pgTable, varchar, uuid, text, timestamp, integer, index, uniqueIndex } from 'drizzle-orm/pg-core';
import { createdAt, updatedAt } from './_shared';
import { leads } from './leads';
import { users } from './users';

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

/** A promotional email the team writes once and sends many times. Plain fields, one fixed layout. */
export const emailTemplates = pgTable('email_templates', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 120 }).notNull(), // only the team sees it
  subject: varchar('subject', { length: 200 }).notNull(),
  preheader: varchar('preheader', { length: 200 }), // the grey line next to the subject in the inbox
  heading: varchar('heading', { length: 200 }).notNull(),
  body: text('body').notNull(), // paragraphs split by an empty line
  ctaLabel: varchar('cta_label', { length: 60 }),
  ctaHref: varchar('cta_href', { length: 2000 }),
  footerAddress: varchar('footer_address', { length: 500 }).notNull(), // the law wants a postal address
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const CAMPAIGN_STATUSES = ['SENDING', 'DONE'] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

/** One send of a template to a list of leads. Subject and fields are copied, so editing the template later does not change it. */
export const emailCampaigns = pgTable('email_campaigns', {
  id: uuid('id').primaryKey().defaultRandom(),
  templateId: uuid('template_id').references(() => emailTemplates.id, { onDelete: 'set null' }),
  name: varchar('name', { length: 120 }).notNull(),
  subject: varchar('subject', { length: 200 }).notNull(),
  preheader: varchar('preheader', { length: 200 }),
  heading: varchar('heading', { length: 200 }).notNull(),
  body: text('body').notNull(),
  ctaLabel: varchar('cta_label', { length: 60 }),
  ctaHref: varchar('cta_href', { length: 2000 }),
  footerAddress: varchar('footer_address', { length: 500 }).notNull(),
  status: varchar('status', { length: 20 }).$type<CampaignStatus>().notNull().default('SENDING'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
});

export const RECIPIENT_STATUSES = [
  'QUEUED',
  'SENT',
  'DELIVERED',
  'BOUNCED',
  'COMPLAINED',
  'FAILED',
  'SKIPPED',
] as const;
export type RecipientStatus = (typeof RECIPIENT_STATUSES)[number];

/** One address in a campaign. The same address is in a campaign once, even if it filled two forms. */
export const emailCampaignRecipients = pgTable(
  'email_campaign_recipients',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => emailCampaigns.id, { onDelete: 'cascade' }),
    leadId: uuid('lead_id').references(() => leads.id, { onDelete: 'set null' }),
    email: varchar('email', { length: 255 }).notNull(),
    fullName: varchar('full_name', { length: 255 }).notNull(),
    status: varchar('status', { length: 20 }).$type<RecipientStatus>().notNull().default('QUEUED'),
    resendId: varchar('resend_id', { length: 100 }), // Resend's email id: the webhook finds the row by it
    attempts: integer('attempts').notNull().default(0),
    error: text('error'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('uq_campaign_recipient_email').on(t.campaignId, t.email),
    index('idx_campaign_recipients_status').on(t.campaignId, t.status),
    index('idx_campaign_recipients_resend').on(t.resendId),
  ],
);

export type EmailTemplate = typeof emailTemplates.$inferSelect;
export type EmailCampaign = typeof emailCampaigns.$inferSelect;
export type EmailCampaignRecipient = typeof emailCampaignRecipients.$inferSelect;
