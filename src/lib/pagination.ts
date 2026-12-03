import { z } from 'zod';
import { asc, desc, type AnyColumn, type SQL } from 'drizzle-orm';

/* ---------- Pagination ---------- */
export const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const pageMeta = (page: number, limit: number, total: number) => ({
  page,
  limit,
  total,
  totalPages: Math.max(1, Math.ceil(total / limit)),
});

export const offsetOf = (page: number, limit: number) => (page - 1) * limit;

/* ---------- Search ---------- */
/** ?q= : ২ থেকে ১০০ অক্ষর (১ অক্ষরে search প্রায় সব row মেলায় — অর্থহীন আর ধীর) */
export const searchQuery = z.string().trim().min(2).max(100).optional();

/** user-এর লেখা % আর _ যেন wildcard হিসেবে কাজ না করে → ILIKE '%…%' pattern */
export const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, '\\$&')}%`;

/* ---------- Sorting (whitelist) ---------- */
/**
 * শুধু এখানে দেওয়া column দিয়েই sort করা যাবে — অন্য কিছু দিলে zod 400 দেবে।
 *
 *   const sort = sortable({ updatedAt: services.updatedAt, title: services.title }, 'updatedAt');
 *   const listQuery = paginationQuery.extend({ q: searchQuery, ...sort.schema });
 *   db.select()…orderBy(...sort.orderBy(q.sortBy, q.sortOrder, services.id))
 *
 * tieBreaker (সাধারণত id): একই title/তারিখের দুটো row থাকলে order স্থির রাখে,
 * নাহলে page 1 আর page 2-এ একই row দুবার আসতে পারে বা কোনো row হারিয়ে যেতে পারে।
 */
export function sortable<K extends string>(columns: Record<K, AnyColumn>, defaultKey: NoInfer<K>) {
  const keys = Object.keys(columns) as [K, ...K[]];
  return {
    schema: {
      sortBy: z.enum(keys).default(defaultKey),
      sortOrder: z.enum(['asc', 'desc']).default('desc'),
    },
    orderBy(sortBy: K, sortOrder: 'asc' | 'desc', tieBreaker: AnyColumn): SQL[] {
      const dir = sortOrder === 'asc' ? asc : desc;
      return [dir(columns[sortBy]), dir(tieBreaker)];
    },
  };
}
