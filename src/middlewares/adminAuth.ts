import type { Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { getCookie } from 'hono/cookie';
import { verify } from 'hono/jwt';
import { eq } from 'drizzle-orm';
import { db } from '../config/db';
import { env } from '../config/env';
import { users } from '../db/schema';
import { AppError } from '../lib/errors';
import type { AppEnv } from '../types';

export const ADMIN_COOKIE = 'exp_admin';

/** The login token of this request: the httpOnly cookie (dashboard), else "Authorization: Bearer" (curl/test). */
export function readToken(c: Context): string | undefined {
  const auth = c.req.header('authorization');
  return getCookie(c, ADMIN_COOKIE) ?? (auth?.startsWith('Bearer ') ? auth.slice(7) : undefined);
}

/**
 * Who the token belongs to, and the user's token_version it was signed with.
 * null when the signature is wrong, the token has expired, or a claim is missing
 * (tokens from before token_version have no `ver`, so they no longer work).
 */
export async function readClaims(token: string): Promise<{ sub: string; ver: number } | null> {
  try {
    const payload = await verify(token, env.JWT_SECRET, 'HS256');
    if (typeof payload.sub !== 'string' || typeof payload.ver !== 'number') return null;
    return { sub: payload.sub, ver: payload.ver };
  } catch {
    return null;
  }
}

/**
 * Admin API-র পাহারা: login করা, active user ছাড়া কেউ ঢুকতে পারবে না।
 * Token-এর `ver` user-এর এখনকার token_version-এর সমান হতে হবে: logout, নতুন password বা
 * account বন্ধ করলে সংখ্যাটা বাড়ে, তখন ওই user-এর আগের সব token সাথে সাথে বাতিল।
 */
export const adminAuth = createMiddleware<AppEnv>(async (c, next) => {
  const token = readToken(c);
  if (!token) throw new AppError(401, 'UNAUTHORIZED', 'Login required');

  const claims = await readClaims(token);
  if (!claims) throw new AppError(401, 'UNAUTHORIZED', 'Session expired or invalid');

  // প্রতিবার DB থেকে user — যাতে deactivate, role বদল বা logout সাথে সাথে কার্যকর হয়
  const [user] = await db
    .select({
      id: users.id,
      email: users.email,
      role: users.role,
      isActive: users.isActive,
      tokenVersion: users.tokenVersion,
    })
    .from(users)
    .where(eq(users.id, claims.sub))
    .limit(1);
  if (!user || !user.isActive) throw new AppError(401, 'UNAUTHORIZED', 'Account not found or disabled');
  if (user.tokenVersion !== claims.ver) throw new AppError(401, 'UNAUTHORIZED', 'Session expired or invalid');

  c.set('user', { id: user.id, email: user.email, role: user.role });
  await next();
});
