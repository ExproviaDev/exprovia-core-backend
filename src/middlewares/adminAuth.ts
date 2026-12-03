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

/**
 * Admin API-র পাহারা: login করা, active user ছাড়া কেউ ঢুকতে পারবে না।
 * Token আসে httpOnly cookie থেকে (dashboard), না থাকলে "Authorization: Bearer" (curl/test)।
 */
export const adminAuth = createMiddleware<AppEnv>(async (c, next) => {
  const auth = c.req.header('authorization');
  const token = getCookie(c, ADMIN_COOKIE) ?? (auth?.startsWith('Bearer ') ? auth.slice(7) : undefined);
  if (!token) throw new AppError(401, 'UNAUTHORIZED', 'Login required');

  let sub: string;
  try {
    const payload = await verify(token, env.JWT_SECRET, 'HS256');
    if (typeof payload.sub !== 'string') throw new Error('missing sub');
    sub = payload.sub;
  } catch {
    throw new AppError(401, 'UNAUTHORIZED', 'Session expired or invalid');
  }

  // প্রতিবার DB থেকে user — যাতে deactivate বা role বদল সাথে সাথে কার্যকর হয়
  const [user] = await db
    .select({ id: users.id, email: users.email, role: users.role, isActive: users.isActive })
    .from(users)
    .where(eq(users.id, sub))
    .limit(1);
  if (!user || !user.isActive) throw new AppError(401, 'UNAUTHORIZED', 'Account not found or disabled');

  c.set('user', { id: user.id, email: user.email, role: user.role });
  await next();
});
