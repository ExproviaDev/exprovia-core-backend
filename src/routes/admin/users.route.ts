import { Hono } from 'hono';
import { and, eq, ilike, ne, or, count } from 'drizzle-orm';
import { db } from '../../config/db';
import { adminSessions, users } from '../../db/schema';
import { AppError, notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { likePattern, sortable } from '../../lib/pagination';
import { keysetPage, keysOf } from '../../lib/keyset';
import { requireRole } from '../../middlewares/rbac';
import { idParam } from '../../validators/common.validator';
import { createUserSchema, listQuery, updateUserSchema } from '../../validators/admin.validator';
import { hashPassword } from '../../lib/password';
import type { AppEnv } from '../../types';

const publicCols = {
  id: users.id,
  email: users.email,
  name: users.name,
  role: users.role,
  isActive: users.isActive,
  lastLoginAt: users.lastLoginAt,
  createdAt: users.createdAt,
};

// ?sortBy=createdAt|name|email|lastLoginAt&sortOrder=asc|desc
const sort = sortable(
  { createdAt: users.createdAt, name: users.name, email: users.email, lastLoginAt: users.lastLoginAt },
  'createdAt',
);
export const userListQuery = listQuery.extend(sort.schema);

const r = new Hono<AppEnv>();
r.use('*', requireRole('SUPER_ADMIN'));

r.get('/', validate('query', userListQuery), async (c) => {
  const { cursor, limit, q, sortBy, sortOrder } = c.req.valid('query');
  const where = q ? or(ilike(users.email, likePattern(q)), ilike(users.name, likePattern(q))) : undefined;
  const spec = sort.spec('users', sortBy, sortOrder, users.id);
  const [page, totalRes] = await Promise.all([
    keysetPage(spec, { cursor, limit }, (p) =>
      db
        .select({ ...publicCols, __key: keysOf(spec) })
        .from(users)
        .where(and(where, p.where))
        .orderBy(...p.orderBy)
        .limit(p.limit),
    ),
    db.select({ total: count() }).from(users).where(where),
  ]);
  return c.json({
    success: true,
    data: page.data,
    meta: { limit, total: totalRes[0]?.total ?? 0, ...page.cursors },
  });
});

r.post('/', validate('json', createUserSchema), async (c) => {
  const { password, ...body } = c.req.valid('json');
  const [row] = await db
    .insert(users)
    .values({ ...body, passwordHash: await hashPassword(password) })
    .returning(publicCols);
  return c.json({ success: true, data: row }, 201);
});

r.patch('/:id', validate('param', idParam), validate('json', updateUserSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { password, ...rest } = c.req.valid('json');
  if (id === c.get('user').id && (rest.isActive === false || (rest.role && rest.role !== 'SUPER_ADMIN'))) {
    throw new AppError(400, 'BAD_REQUEST', 'You cannot disable or demote your own account');
  }
  const patch = { ...rest, ...(password ? { passwordHash: await hashPassword(password) } : {}) };
  const row = await db.transaction(async (tx) => {
    const [updated] = await tx.update(users).set(patch).where(eq(users.id, id)).returning(publicCols);
    // A new password or a disabled account ends the user's sessions on every device (see adminAuth).
    // An admin who changes their own password stays logged in here.
    if (updated && (password || rest.isActive === false)) {
      const me = c.get('user');
      await tx
        .delete(adminSessions)
        .where(
          and(eq(adminSessions.userId, id), id === me.id ? ne(adminSessions.id, me.sessionId) : undefined),
        );
    }
    return updated;
  });
  if (!row) throw notFound('User');
  return c.json({ success: true, data: row });
});

r.delete('/:id', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  if (id === c.get('user').id) throw new AppError(400, 'BAD_REQUEST', 'You cannot delete your own account');
  const [row] = await db.delete(users).where(eq(users.id, id)).returning({ id: users.id });
  if (!row) throw notFound('User');
  return c.json({ success: true, data: { deleted: true } });
});

export default r;
