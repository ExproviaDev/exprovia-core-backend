import { pgTable, pgEnum, uuid, varchar, text, boolean, timestamp } from 'drizzle-orm/pg-core';
import { createdAt, updatedAt } from './_shared';

export const userRoleEnum = pgEnum('user_role', ['SUPER_ADMIN', 'CONTENT_WRITER', 'LEAD_MANAGER']);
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
