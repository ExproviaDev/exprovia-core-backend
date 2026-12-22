import { boolean, jsonb, pgTable, uuid } from 'drizzle-orm/pg-core';
import { updatedAt } from './_shared';
import { sites } from './sites';

export const leadFormSettings = pgTable('lead_form_settings', {
  siteId: uuid('site_id')
    .primaryKey()
    .references(() => sites.id, { onDelete: 'cascade' }),
  budgetOptions: jsonb('budget_options').$type<string[]>().notNull().default([]),
  // "WordPress", "Shopify" …: empty = this website's form has no project type
  projectTypes: jsonb('project_types').$type<string[]>().notNull().default([]),
  // off for a site whose visitors may not leave an email (a Fiverr or Upwork portfolio)
  emailRequired: boolean('email_required').notNull().default(true),
  serviceCategoryIds: jsonb('service_category_ids').$type<string[]>().notNull().default([]),
  updatedAt: updatedAt(),
});
