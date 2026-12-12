import { z } from 'zod';
import { LUCIDE_ICON_NAMES } from '../lib/lucideIcons';

// সব module-এ বারবার লাগে এমন zod schema — এক জায়গায়, যাতে নিয়ম সব route-এ একই থাকে

/** URL-এ বসে: "cloud-architecture" — ছোট হাতের অক্ষর, সংখ্যা, মাঝে একটা করে hyphen */
export const slugSchema = z
  .string()
  .min(2)
  .max(255)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and single hyphens');

/** Lucide icon name from react-icons/lu, e.g. "LuShoppingCart". The website renders it by this name. */
export const lucideIcon = z
  .string()
  .trim()
  .refine((v) => LUCIDE_ICON_NAMES.has(v), 'Pick an icon from the list (a Lucide name like LuShoppingCart)');

export const idParam = z.object({ id: z.string().uuid() });
export const slugParam = z.object({ slug: slugSchema });

export const seoSchema = z.object({
  metaTitle: z.string().trim().min(1).max(120),
  metaDescription: z.string().trim().min(1).max(320),
  keywords: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  // শুধু http/https — "javascript:" বা "data:" URL frontend-এ বসলে XSS হতে পারে
  ogImage: z
    .string()
    .url()
    .refine((v) => /^https?:\/\//i.test(v), 'Image URL must start with http:// or https://')
    .optional(),
});

/**
 * Site-এর allowedOrigins-এর একটা origin: scheme + host (+ port), path বা শেষে "/" নয়।
 * কোনো wildcard ("*") চলবে না — শুধু হুবহু লেখা site-ই backend ডাকতে পারবে।
 * Browser Origin header সবসময় ছোট হাতের অক্ষরে পাঠায়, তাই এখানেও ছোট হাতে রাখি।
 */
export const originSchema = z
  .string()
  .trim()
  .toLowerCase()
  .refine(
    (v) => /^https?:\/\/[^/\s]+$/.test(v),
    'Origin must look like https://example.com (no path, no trailing slash)',
  );
