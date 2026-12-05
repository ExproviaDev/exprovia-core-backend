import { Hono } from 'hono';
import { count, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../config/db';
import { revalidationLogs, sites } from '../../db/schema';
import { badRequest, notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { offsetOf, pageMeta, paginationQuery } from '../../lib/pagination';
import { requireRole } from '../../middlewares/rbac';
import { Revalidation } from '../../services/revalidation.service';
import type { AppEnv } from '../../types';

const r = new Hono<AppEnv>();
r.use('*', requireRole('SUPER_ADMIN'));

const siteParam = z.object({ siteId: z.string().uuid() });
// a path on the website ("/services/cloud") or "*" for the whole site
const revalPath = z
  .string()
  .trim()
  .max(300)
  .refine((p) => p === '*' || p.startsWith('/'), 'Path must start with / (or be * for the whole site)');

// GET /admin/revalidation/logs?siteId=&page=&limit=  — newest first
r.get(
  '/logs',
  validate('query', paginationQuery.extend({ siteId: z.string().uuid().optional() })),
  async (c) => {
    const { page, limit, siteId } = c.req.valid('query');
    const where = siteId ? eq(revalidationLogs.siteId, siteId) : undefined;
    const [rows, totalRes] = await Promise.all([
      db
        .select()
        .from(revalidationLogs)
        .where(where)
        .orderBy(desc(revalidationLogs.createdAt), desc(revalidationLogs.id))
        .limit(limit)
        .offset(offsetOf(page, limit)),
      db.select({ total: count() }).from(revalidationLogs).where(where),
    ]);
    return c.json({ success: true, data: rows, meta: pageMeta(page, limit, totalRes[0]?.total ?? 0) });
  },
);

// POST /admin/revalidation/:siteId  { "paths": ["/services"] }  — no paths = "*" (the whole site)
// Waits for the website and returns the result, unlike the automatic fire-and-forget calls.
r.post(
  '/:siteId',
  validate('param', siteParam),
  validate('json', z.object({ paths: z.array(revalPath).min(1).max(200).default(['*']) })),
  async (c) => {
    const { siteId } = c.req.valid('param');
    const [site] = await db.select({ isActive: sites.isActive }).from(sites).where(eq(sites.id, siteId));
    if (!site) throw notFound('Site');
    // turned-off sites are skipped by run(); say so instead of returning an empty list
    if (!site.isActive) throw badRequest('This website is turned off');
    const results = await Revalidation.run({ siteIds: [siteId], paths: c.req.valid('json').paths }, 'manual');
    return c.json({ success: true, data: results });
  },
);

export default r;
