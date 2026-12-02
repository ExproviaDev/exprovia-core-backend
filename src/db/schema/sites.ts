import { sql } from 'drizzle-orm';
import { pgTable, uuid, varchar, text, boolean, jsonb } from 'drizzle-orm/pg-core';
import { createdAt, updatedAt } from './_shared';

export const sites = pgTable('sites', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 255 }).notNull(),
  slug: varchar('slug', { length: 100 }).notNull().unique(),
  apiKeyHash: varchar('api_key_hash', { length: 64 }).notNull().unique(),
  apiKeyPrefix: varchar('api_key_prefix', { length: 20 }).notNull(),
  allowedOrigins: jsonb('allowed_origins')
    .$type<string[]>()
    .notNull()
    .default(sql`'[]'::jsonb`),
  revalidationUrl: text('revalidation_url'),
  revalidationSecret: varchar('revalidation_secret', { length: 255 }),
  aiSystemPrompt: text('ai_system_prompt').notNull().default(''),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export type Site = typeof sites.$inferSelect;
