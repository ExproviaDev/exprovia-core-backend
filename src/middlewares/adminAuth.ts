import type { Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { getCookie } from 'hono/cookie';
import { verify } from 'hono/jwt';
import { and, eq, gt } from 'drizzle-orm';
import { db } from '../config/db';
import { env } from '../config/env';
import { adminSessions, users } from '../db/schema';
import { AppError } from '../lib/errors';
import type { AppEnv } from '../types';

export const ADMIN_COOKIE = 'exp_admin';

/** The login token of this request: the httpOnly cookie (dashboard), else "Authorization: Bearer" (curl/test). */
export function readToken(c: Context): string | undefined {
  const auth = c.req.header('authorization');
  return getCookie(c, ADMIN_COOKIE) ?? (auth?.startsWith('Bearer ') ? auth.slice(7) : undefined);
}

/**
 * Who the token belongs to, and its session (the admin_sessions row made at login).
 * null when the signature is wrong, the token has expired, or a claim is missing
 * (tokens from before admin_sessions have no `sid`, so they no longer work).
 */
export async function readClaims(token: string): Promise<{ sub: string; sid: string } | null> {
  try {
    const payload = await verify(token, env.JWT_SECRET, 'HS256');
    if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string') return null;
    return { sub: payload.sub, sid: payload.sid };
  } catch {
    return null;
  }
}

/**
 * Admin API-র পাহারা: login করা, active user ছাড়া কেউ ঢুকতে পারবে না।
 * Token-এর session (`sid`) admin_sessions-এ থাকতে হবে: logout সেই row মোছে, তাই শুধু ওই
 * device-এর token সাথে সাথে বাতিল হয়। নতুন password বা account বন্ধ করলে user-এর সব row মোছে।
 */
export const adminAuth = createMiddleware<AppEnv>(async (c, next) => {
  const token = readToken(c);
  if (!token) throw new AppError(401, 'UNAUTHORIZED', 'Login required');

  const claims = await readClaims(token);
  if (!claims) throw new AppError(401, 'UNAUTHORIZED', 'Session expired or invalid');

  // প্রতিবার DB থেকে user আর session — যাতে deactivate, role বদল বা logout সাথে সাথে কার্যকর হয়
  const [user] = await db
    .select({ id: users.id, email: users.email, role: users.role, isActive: users.isActive })
    .from(adminSessions)
    .innerJoin(users, eq(users.id, adminSessions.userId))
    .where(
      and(
        eq(adminSessions.id, claims.sid),
        eq(adminSessions.userId, claims.sub),
        gt(adminSessions.expiresAt, new Date()),
      ),
    )
    .limit(1);
  if (!user || !user.isActive) throw new AppError(401, 'UNAUTHORIZED', 'Session expired or invalid');

  c.set('user', { id: user.id, email: user.email, role: user.role, sessionId: claims.sid });
  await next();
});
