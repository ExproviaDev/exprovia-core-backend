import { Hono } from 'hono';
import { and, eq, sql } from 'drizzle-orm';
import { sign } from 'hono/jwt';
import { setCookie, deleteCookie } from 'hono/cookie';
import { db } from '../../config/db';
import { env } from '../../config/env';
import { users } from '../../db/schema';
import { AppError, notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { loginSchema } from '../../validators/admin.validator';
import { adminAuth, ADMIN_COOKIE, readClaims, readToken } from '../../middlewares/adminAuth';
import { rateLimit } from '../../middlewares/rateLimiter';
import { hashPassword, verifyPassword } from '../../lib/password';
import type { AppEnv } from '../../types';

// user না থাকলেও hash verify চালাই → response time দেখে email আছে কিনা বোঝা যাবে না
const DUMMY_HASH = await hashPassword('timing-safe-dummy-password');

// set আর delete-এ একই option — না হলে browser cookie মুছতে নাও পারে
const cookieOptions = {
  httpOnly: true,
  secure: env.isProd,
  sameSite: 'Lax',
  path: '/',
} as const;

const r = new Hono<AppEnv>();

// POST /admin/auth/login — ১৫ মিনিটে একই email-এ ১০ বারের বেশি না.
// Counted per email, not per IP: behind the dashboard proxy every browser arrives from the
// dashboard server's address, so an IP limit was one shared bucket that anyone could fill.
r.post(
  '/login',
  validate('json', loginSchema),
  rateLimit({
    name: 'login',
    max: 10,
    windowMs: 15 * 60_000,
    // validate() already parsed the body (Hono caches it); the email is trimmed and lowercased
    key: async (c) => loginSchema.parse(await c.req.json()).email,
  }),
  async (c) => {
    const { email, password } = c.req.valid('json');
    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    const valid = await verifyPassword(user?.passwordHash ?? DUMMY_HASH, password);
    // ভুল email, ভুল password, disabled — তিনটাতেই একই উত্তর
    if (!user || !valid || !user.isActive) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
    }

    const maxAge = env.JWT_EXPIRES_HOURS * 3600;
    const token = await sign(
      // ver: adminAuth refuses the token once the user's token_version moves past it (logout)
      { sub: user.id, role: user.role, ver: user.tokenVersion, exp: Math.floor(Date.now() / 1000) + maxAge },
      env.JWT_SECRET,
      'HS256',
    );
    setCookie(c, ADMIN_COOKIE, token, { ...cookieOptions, maxAge });
    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));

    return c.json({
      success: true,
      data: { user: { id: user.id, email: user.email, name: user.name, role: user.role } },
    });
  },
);

// POST /admin/auth/logout — cookie মোছে, আর user-এর token_version এক বাড়ায়: এই token আর ওই user-এর
// অন্য সব device-এর token সাথে সাথে 401 পায়। Login ছাড়াও ডাকা যায় (মেয়াদ শেষ token হলেও cookie মোছে)।
r.post('/logout', async (c) => {
  const token = readToken(c);
  const claims = token ? await readClaims(token) : null;
  if (claims) {
    // Only a token that is still live moves the number: an old, already ended token must not end the
    // session the user has opened since.
    await db
      .update(users)
      .set({ tokenVersion: sql`${users.tokenVersion} + 1` })
      .where(and(eq(users.id, claims.sub), eq(users.tokenVersion, claims.ver)));
  }
  deleteCookie(c, ADMIN_COOKIE, cookieOptions);
  return c.json({ success: true, data: { loggedOut: true } });
});

// GET /admin/auth/me — dashboard শুরুতে এটা দিয়ে বোঝে login আছে কিনা
r.get('/me', adminAuth, async (c) => {
  const [me] = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      role: users.role,
      lastLoginAt: users.lastLoginAt,
    })
    .from(users)
    .where(eq(users.id, c.get('user').id))
    .limit(1);
  if (!me) throw notFound('User');
  return c.json({ success: true, data: me });
});

export default r;
