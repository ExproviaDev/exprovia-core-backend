import { pgTable, uuid, varchar, text, integer, boolean, jsonb, index } from 'drizzle-orm/pg-core';
import { createdAt } from './_shared';
import { sites } from './sites';

export const revalidationLogs = pgTable(
  'revalidation_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    siteId: uuid('site_id')
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    reason: varchar('reason', { length: 100 }).notNull(),
    paths: jsonb('paths').$type<string[]>().notNull(),
    statusCode: integer('status_code'),
    ok: boolean('ok').notNull(),
    error: text('error'),
    durationMs: integer('duration_ms').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('idx_reval_site_created').on(t.siteId, t.createdAt)],
);
