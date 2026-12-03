import { Hono } from 'hono';
import { asc, eq } from 'drizzle-orm';
import { db } from '../../config/db';
import { sites, type Site } from '../../db/schema';
import { notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { generateSecret, generateSiteKey } from '../../lib/crypto';
import { requireRole } from '../../middlewares/rbac';
import { idParam } from '../../validators/common.validator';
import { createSiteSchema, updateSiteSchema } from '../../validators/admin.validator';
import { SiteRegistry } from '../../services/siteRegistry.service';
import { cache } from '../../services/cache.service';
import type { AppEnv } from '../../types';

/** hash কখনো বাইরে যাবে না */
const toDto = ({ apiKeyHash, ...rest }: Site) => rest;

const r = new Hono<AppEnv>();
r.use('*', requireRole('SUPER_ADMIN'));

r.get('/', async (c) => {
  const rows = await db.select().from(sites).orderBy(asc(sites.name));
  return c.json({ success: true, data: rows.map(toDto) });
});

r.get('/:id', validate('param', idParam), async (c) => {
  const [row] = await db
    .select()
    .from(sites)
    .where(eq(sites.id, c.req.valid('param').id));
  if (!row) throw notFound('Site');
  return c.json({ success: true, data: toDto(row) });
});

r.post('/', validate('json', createSiteSchema), async (c) => {
  const body = c.req.valid('json');
  const key = generateSiteKey();
  const [row] = await db
    .insert(sites)
    .values({ ...body, apiKeyHash: key.hash, apiKeyPrefix: key.prefix, revalidationSecret: generateSecret() })
    .returning();
  SiteRegistry.invalidate();
  // apiKey শুধু এই একবারই দেখানো হয়
  return c.json({ success: true, data: { ...toDto(row!), apiKey: key.raw } }, 201);
});

r.patch('/:id', validate('param', idParam), validate('json', updateSiteSchema), async (c) => {
  const { id } = c.req.valid('param');
  const [row] = await db.update(sites).set(c.req.valid('json')).where(eq(sites.id, id)).returning();
  if (!row) throw notFound('Site');
  SiteRegistry.invalidate();
  await cache.delByPrefix(`site:${id}:`);
  return c.json({ success: true, data: toDto(row) });
});

r.post('/:id/rotate-key', validate('param', idParam), async (c) => {
  const key = generateSiteKey();
  const [row] = await db
    .update(sites)
    .set({ apiKeyHash: key.hash, apiKeyPrefix: key.prefix })
    .where(eq(sites.id, c.req.valid('param').id))
    .returning();
  if (!row) throw notFound('Site');
  SiteRegistry.invalidate(); // পুরোনো key সাথে সাথে বাতিল
  return c.json({ success: true, data: { ...toDto(row), apiKey: key.raw } });
});

r.post('/:id/rotate-revalidation-secret', validate('param', idParam), async (c) => {
  const [row] = await db
    .update(sites)
    .set({ revalidationSecret: generateSecret() })
    .where(eq(sites.id, c.req.valid('param').id))
    .returning();
  if (!row) throw notFound('Site');
  return c.json({ success: true, data: toDto(row) });
});

export default r;
