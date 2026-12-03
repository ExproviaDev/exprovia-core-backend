import { createMiddleware } from 'hono/factory';
import { AppError } from '../lib/errors';
import type { UserRole } from '../db/schema';
import type { AppEnv } from '../types';

/**
 * Role-এর পাহারা — সবসময় adminAuth-এর পরে বসবে (user ওখান থেকেই আসে)।
 * যেমন: r.use('*', requireRole('CONTENT_WRITER')) → CONTENT_WRITER আর SUPER_ADMIN ঢুকতে পারবে।
 * SUPER_ADMIN সবসময় allowed।
 */
export const requireRole = (...roles: UserRole[]) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const user = c.get('user');
    if (!user) throw new AppError(401, 'UNAUTHORIZED', 'Login required');
    if (user.role !== 'SUPER_ADMIN' && !roles.includes(user.role)) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission for this action');
    }
    await next();
  });
