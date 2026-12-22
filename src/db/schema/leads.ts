import {
  pgTable,
  uuid,
  varchar,
  text,
  jsonb,
  timestamp,
  index,
  boolean,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { createdAt } from './_shared';
import { sites } from './sites';

export const LEAD_STATUSES = ['NEW', 'PROCESSED', 'ARCHIVED'] as const;
export const SYNC_STATUSES = ['PENDING', 'SYNCED', 'FAILED', 'SKIPPED'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export type SyncStatus = (typeof SYNC_STATUSES)[number];

export const leads = pgTable(
  'leads',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sourceSiteId: uuid('source_site_id')
      .notNull()
      .references(() => sites.id, { onDelete: 'restrict' }),
    sourcePageUrl: text('source_page_url').notNull(),
    fullName: varchar('full_name', { length: 255 }).notNull(),
    // null only from a website whose lead form does not require it (lead_form_settings.email_required)
    email: varchar('email', { length: 255 }),
    phone: varchar('phone', { length: 50 }),
    message: text('message').notNull(),
    company: varchar('company', { length: 255 }),
    serviceInterest: varchar('service_interest', { length: 255 }),
    goal: text('goal'),
    budget: varchar('budget', { length: 255 }),
    projectType: varchar('project_type', { length: 100 }),
    // promotional email only goes to leads who ticked the box on the form
    marketingConsent: boolean('marketing_consent').notNull().default(false),
    consentAt: timestamp('consent_at', { withTimezone: true }),
    // the secret in this lead's unsubscribe link (old rows get one from the migration)
    unsubscribeToken: varchar('unsubscribe_token', { length: 64 })
      .notNull()
      .default(sql`replace(gen_random_uuid()::text, '-', '')`),
    utmSource: varchar('utm_source', { length: 255 }),
    utmMedium: varchar('utm_medium', { length: 255 }),
    utmCampaign: varchar('utm_campaign', { length: 255 }),
    referrer: text('referrer'),
    extraFields: jsonb('extra_fields').$type<Record<string, unknown>>(),
    status: varchar('status', { length: 50 }).$type<LeadStatus>().notNull().default('NEW'),
    thirdPartySyncStatus: varchar('third_party_sync_status', { length: 50 })
      .$type<SyncStatus>()
      .notNull()
      .default('PENDING'),
    thirdPartyLogs: jsonb('third_party_logs').$type<Record<string, unknown>>(),
    notifiedAt: timestamp('notified_at', { withTimezone: true }),
    ipAddress: varchar('ip_address', { length: 64 }),
    userAgent: text('user_agent'),
    createdAt: createdAt(),
  },
  (t) => [
    // admin list: "এই site-এর (এই status-এর) lead, নতুনগুলো আগে"
    index('idx_leads_site_status_created').on(t.sourceSiteId, t.status, t.createdAt),
    index('idx_leads_site_created').on(t.sourceSiteId, t.createdAt),
    index('idx_leads_status_created').on(t.status, t.createdAt),
    index('idx_leads_created').on(t.createdAt),
    uniqueIndex('uq_leads_unsubscribe_token').on(t.unsubscribeToken),
    index('idx_leads_email').on(t.email), // filter ছাড়া list + from/to
    // ?q= search
    index('idx_leads_name_trgm').using('gin', t.fullName.op('gin_trgm_ops')),
    index('idx_leads_email_trgm').using('gin', t.email.op('gin_trgm_ops')),
    // recoverPending(): শুধু অসমাপ্ত lead — partial index, তাই খুব ছোট থাকে
    index('idx_leads_unfinished')
      .on(t.createdAt)
      .where(sql`${t.notifiedAt} IS NULL OR ${t.thirdPartySyncStatus} = 'PENDING'`),
  ],
);

export type Lead = typeof leads.$inferSelect;
