import { z } from 'zod';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { keyOf, type KeysetSpec } from './keyset';

/* ---------- Pagination ---------- */
/**
 * The admin lists: a page at a time by cursor (lib/keyset.ts), 20 rows unless ?limit= (at most 100).
 * ?cursor= is meta.nextCursor or meta.prevCursor of the page before; it is checked against the list's
 * sort, so it is read in the route (keysetPage), not here.
 */
export const paginationQuery = z.object({
  cursor: z.string().min(1).max(2000).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

/* ---------- Search ---------- */
/** ?q= : ২ থেকে ১০০ অক্ষর (১ অক্ষরে search প্রায় সব row মেলায় — অর্থহীন আর ধীর) */
export const searchQuery = z
  .string()
  .trim()
  .min(2)
  .max(100)
  // Postgres refuses a NUL in text: a 400 here, not a 500 there
  .refine((v) => !v.includes('\0'), 'Not a valid search')
  .optional();

/** user-এর লেখা % আর _ যেন wildcard হিসেবে কাজ না করে → ILIKE '%…%' pattern */
export const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, '\\$&')}%`;

/* ---------- Sorting (whitelist) ---------- */
/**
 * শুধু এখানে দেওয়া column দিয়েই sort করা যাবে — অন্য কিছু দিলে zod 400 দেবে।
 *
 *   const sort = sortable({ updatedAt: services.updatedAt, title: services.title }, 'updatedAt');
 *   const listQuery = paginationQuery.extend({ q: searchQuery, ...sort.schema });
 *   keysetPage(sort.spec('services', q.sortBy, q.sortOrder, services.id), q, ({ where, orderBy, limit }) => …)
 *
 * tieBreaker (সাধারণত id): একই title/তারিখের দুটো row থাকলে order স্থির রাখে,
 * নাহলে একটা page-এর row পরের page-এ আবার আসতে পারে বা কোনো row হারিয়ে যেতে পারে।
 */
export function sortable<K extends string>(columns: Record<K, PgColumn>, defaultKey: NoInfer<K>) {
  const keys = Object.keys(columns) as [K, ...K[]];
  return {
    schema: {
      sortBy: z.enum(keys).default(defaultKey),
      sortOrder: z.enum(['asc', 'desc']).default('desc'),
    },
    /** The list's cursor keys: the chosen column, then the tie breaker, both the chosen way */
    spec(list: string, sortBy: K, sortOrder: 'asc' | 'desc', tieBreaker: PgColumn): KeysetSpec {
      return {
        sig: `${list}:${sortBy}:${sortOrder}`,
        keys: [keyOf(columns[sortBy], sortOrder), keyOf(tieBreaker, sortOrder)],
      };
    },
  };
}
