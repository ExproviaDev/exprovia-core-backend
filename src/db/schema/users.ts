import { pgTable, pgEnum, uuid, varchar, text, boolean, timestamp, index } from 'drizzle-orm/pg-core';
import { createdAt, updatedAt } from './_shared';

export const userRoleEnum = pgEnum('user_role', ['SUPER_ADMIN', 'CONTENT_WRITER', 'LEAD_MANAGER', 'HR']);
export type UserRole = (typeof userRoleEnum.enumValues)[number];

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: varchar('email', { length: 255 }).notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  name: varchar('name', { length: 255 }).notNull(),
  role: userRoleEnum('role').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export type User = typeof users.$inferSelect;

/**
 * One row per login (one browser or device). The login token carries the row id (`sid`), and
 * adminAuth accepts the token only while its row is here. Logout deletes that one row, so only
 * that device is logged out. A new password or a disabled account deletes all the user's rows.
 * Expired rows are cleared at the next login.
 */
export const adminSessions = pgTable(
  'admin_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('idx_admin_sessions_user').on(t.userId), index('idx_admin_sessions_expires').on(t.expiresAt)],
);
