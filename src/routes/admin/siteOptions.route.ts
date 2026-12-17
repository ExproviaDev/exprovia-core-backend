import { Hono } from 'hono';
import { asc } from 'drizzle-orm';
import { db } from '../../config/db';
import { sites } from '../../db/schema';
import { requireRole } from '../../middlewares/rbac';
import type { AppEnv } from '../../types';

/** Minimal website details used by content writers when assigning content, and by HR for job posts. */
const r = new Hono<AppEnv>();
r.use('*', requireRole('CONTENT_WRITER', 'HR'));

r.get('/', async (c) => {
  const rows = await db
    .select({ id: sites.id, name: sites.name, slug: sites.slug, isActive: sites.isActive })
    .from(sites)
    .orderBy(asc(sites.name));
  return c.json({ success: true, data: rows });
});

export default r;
