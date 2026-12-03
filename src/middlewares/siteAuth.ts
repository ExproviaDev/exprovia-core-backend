import { createMiddleware } from 'hono/factory';
import { AppError } from '../lib/errors';
import { sha256 } from '../lib/crypto';
import { SiteRegistry } from '../services/siteRegistry.service';
import type { AppEnv } from '../types';

/**
 * Public API-র পাহারা: শুধু DB-র whitelist-এ থাকা active site-ই ঢুকতে পারে।
 * 1) x-site-key লাগবেই → hash মিলিয়ে কোন site, সেটা বের করি (কোন site-এর data দেব সেটাও এখান থেকে)
 * 2) Browser থেকে এলে Origin থাকে → সেটা ওই site-এর allowedOrigins-এ হুবহু থাকতে হবে। কোনো "*" নেই।
 *    Next.js server-side fetch-এ Origin থাকে না → শুধু key দিয়েই চলে।
 */
export const siteAuth = createMiddleware<AppEnv>(async (c, next) => {
  const key = c.req.header('x-site-key');
  if (!key) throw new AppError(401, 'MISSING_SITE_KEY', 'Missing x-site-key header');

  const site = await SiteRegistry.findByKeyHash(sha256(key));
  if (!site || !site.isActive) throw new AppError(403, 'INVALID_SITE_KEY', 'Invalid or inactive site key');

  const origin = c.req.header('origin');
  if (origin && !site.allowedOrigins.includes(origin)) {
    throw new AppError(403, 'ORIGIN_NOT_ALLOWED', 'This origin is not allowed for this site');
  }

  c.set('site', site);
  await next();
});
