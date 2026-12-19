import { Hono } from 'hono';
import { and, count, eq, getTableColumns } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../config/db';
import { revalidationLogs, sites } from '../../db/schema';
import { badRequest, notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { paginationQuery } from '../../lib/pagination';
import { keyOf, keysetPage, keysOf } from '../../lib/keyset';
import { requireRole } from '../../middlewares/rbac';
import { allTagsFor, Revalidation } from '../../services/revalidation.service';
import type { AppEnv } from '../../types';

const r = new Hono<AppEnv>();
r.use('*', requireRole('SUPER_ADMIN'));

const siteParam = z.object({ siteId: z.string().uuid() });
// a frontend cache tag: "service-pages", "service-page:ai-chatbots", "bootstrap" …
const revalTag = z
  .string()
  .trim()
  .regex(
    /^[a-z0-9][a-z0-9:_-]{0,255}$/,
    'Use lowercase letters, numbers, -, _ or : (e.g. service-page:ai-chatbots)',
  );

export const revalidationLogsQuery = paginationQuery.extend({ siteId: z.string().uuid().optional() });
/** no tags = every tag (the whole site) */
export const revalidateBodySchema = z.object({ tags: z.array(revalTag).min(1).max(50).optional() });

// GET /admin/revalidation/logs?siteId=&cursor=&limit=  — newest first
const logSpec = {
  sig: 'revalidation-logs',
  keys: [keyOf(revalidationLogs.createdAt, 'desc'), keyOf(revalidationLogs.id, 'desc')],
};
r.get('/logs', validate('query', revalidationLogsQuery), async (c) => {
  const { cursor, limit, siteId } = c.req.valid('query');
  const where = siteId ? eq(revalidationLogs.siteId, siteId) : undefined;
  const [page, totalRes] = await Promise.all([
    keysetPage(logSpec, { cursor, limit }, (p) =>
      db
        .select({ ...getTableColumns(revalidationLogs), __key: keysOf(logSpec) })
        .from(revalidationLogs)
        .where(and(where, p.where))
        .orderBy(...p.orderBy)
        .limit(p.limit),
    ),
    db.select({ total: count() }).from(revalidationLogs).where(where),
  ]);
  return c.json({
    success: true,
    data: page.data,
    meta: { limit, total: totalRes[0]?.total ?? 0, ...page.cursors },
  });
});

// POST /admin/revalidation/:siteId  { "tags": ["service-pages"] }  — no tags = every tag (the whole site)
// Waits for the website and returns the result, unlike the automatic fire-and-forget calls.
r.post('/:siteId', validate('param', siteParam), validate('json', revalidateBodySchema), async (c) => {
  const { siteId } = c.req.valid('param');
  const [site] = await db.select({ isActive: sites.isActive }).from(sites).where(eq(sites.id, siteId));
  if (!site) throw notFound('Site');
  // turned-off sites are skipped by run(); say so instead of returning an empty list
  if (!site.isActive) throw badRequest('This website is turned off');
  const tags = c.req.valid('json').tags ?? (await allTagsFor(siteId));
  const results = await Revalidation.run({ siteIds: [siteId], tags }, 'manual');
  return c.json({ success: true, data: results });
});

export default r;
