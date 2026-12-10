import { jsonb, pgTable, uuid } from 'drizzle-orm/pg-core';
import { updatedAt } from './_shared';
import { sites } from './sites';

export const leadFormSettings = pgTable('lead_form_settings', {
  siteId: uuid('site_id')
    .primaryKey()
    .references(() => sites.id, { onDelete: 'cascade' }),
  budgetOptions: jsonb('budget_options').$type<string[]>().notNull().default([]),
  serviceCategoryIds: jsonb('service_category_ids').$type<string[]>().notNull().default([]),
  updatedAt: updatedAt(),
});
