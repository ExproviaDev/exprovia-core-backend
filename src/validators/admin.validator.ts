import { z } from 'zod';
import { originSchema, slugSchema } from './common.validator';
import { userRoleEnum } from '../db/schema';
import { paginationQuery, searchQuery } from '../lib/pagination';

const atLeastOne = (v: object) => Object.keys(v).length > 0;
const AT_LEAST_ONE = 'Provide at least one field to update';

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(200),
});

// ⚠️ update schema-তে কখনো .default() রাখবে না — না হলে PATCH-এ যে field পাঠাওনি সেটাও default-এ reset হয়ে যাবে
const siteFields = {
  name: z.string().trim().min(2).max(255),
  slug: slugSchema.max(100),
  allowedOrigins: z.array(originSchema).min(1).max(20),
  // backend নিজে এই URL-এ POST করে — তাই শুধু http/https
  revalidationUrl: z
    .string()
    .url()
    .refine((v) => /^https?:\/\//i.test(v), 'URL must start with http:// or https://')
    .nullable(),
  aiSystemPrompt: z.string().max(5000),
  isActive: z.boolean(),
};
export const createSiteSchema = z.object({
  ...siteFields,
  revalidationUrl: siteFields.revalidationUrl.optional(),
  aiSystemPrompt: siteFields.aiSystemPrompt.default(''),
  isActive: siteFields.isActive.default(true),
});
export const updateSiteSchema = z.object(siteFields).partial().refine(atLeastOne, AT_LEAST_ONE);

const password = z.string().min(10, 'Password must be at least 10 characters').max(200);
export const createUserSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  name: z.string().trim().min(2).max(255),
  role: z.enum(userRoleEnum.enumValues),
  password,
});
// খালি {} এলে drizzle-এর .set({}) error দেয় (500) — তাই এখানেই 400
export const updateUserSchema = z
  .object({
    name: z.string().trim().min(2).max(255),
    role: z.enum(userRoleEnum.enumValues),
    isActive: z.boolean(),
    password,
  })
  .partial()
  .refine(atLeastOne, AT_LEAST_ONE);

// সাধারণ list query (page, limit, q)। প্রতিটা route নিজের sort whitelist এর সাথে .extend() করে।
export const listQuery = paginationQuery.extend({ q: searchQuery });
