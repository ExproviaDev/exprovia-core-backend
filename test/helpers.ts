import { eq } from 'drizzle-orm';
import { db } from '../src/config/db';
import { serviceCategories } from '../src/db/schema';
import { app } from '../src/app';
import { DEV_PASSWORD, devKey } from '../src/db/seed';

export const KEY_MAIN = devKey('exprovia-main');
export const KEY_P1 = devKey('portfolio-1');

export const publicGet = (path: string, key?: string, headers: Record<string, string> = {}) =>
  app.request(`/api/v1/public${path}`, { headers: { ...(key ? { 'x-site-key': key } : {}), ...headers } });

export async function loginAs(email: string) {
  const res = await app.request('/api/v1/admin/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: DEV_PASSWORD }),
  });
  if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status}`);
  return res.headers.get('set-cookie')!.split(';')[0]!; // "exp_admin=..."
}

export const adminReq = (cookie: string, method: string, path: string, body?: unknown) =>
  app.request(`/api/v1/admin${path}`, {
    method,
    headers: { cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });

/** The id of a category from migration 0002 (default: AI Agents & Automation) */
export async function categoryId(slug = 'ai-agents') {
  const [row] = await db
    .select({ id: serviceCategories.id })
    .from(serviceCategories)
    .where(eq(serviceCategories.slug, slug));
  if (!row) throw new Error(`category ${slug} missing — did the migrations run?`);
  return row.id;
}

/** Everything a services row needs, for tests that insert straight into the table. Published by default. */
export async function serviceValues(
  s: { slug: string; title: string; shortDescription?: string },
  status: 'draft' | 'published' = 'published',
) {
  const shortDescription = s.shortDescription ?? `${s.title} for tests.`;
  return {
    ...s,
    shortDescription,
    categoryId: await categoryId(),
    status,
    metaTitle: s.title,
    metaDescription: shortDescription,
    ctaLabel: 'Book a free consultation',
    ctaHref: '/#contact',
    heroHeading: s.title,
    heroIntro: shortDescription,
  };
}
