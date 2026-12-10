import { Hono } from 'hono';
import { and, count, eq, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import { db } from '../../config/db';
import { locationPages, services } from '../../db/schema';
import { AppError, badRequest, notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { cleanHtml } from '../../lib/html';
import { likePattern, offsetOf, pageMeta } from '../../lib/pagination';
import { requireRole } from '../../middlewares/rbac';
import { idParam } from '../../validators/common.validator';
import {
  bulkLocationSchema,
  createLocationSchema,
  locationListQuery,
  locationSort,
  updateLocationSchema,
} from '../../validators/content.validator';
import { deleteMappings } from '../../services/entity.service';
import { Revalidation } from '../../services/revalidation.service';
import type { AppEnv } from '../../types';

const r = new Hono<AppEnv>();
r.use('*', requireRole('CONTENT_WRITER'));

async function serviceSlugMap(ids: string[]) {
  const rows = await db
    .select({ id: services.id, slug: services.slug })
    .from(services)
    .where(inArray(services.id, ids));
  return new Map(rows.map((s) => [s.id, s.slug]));
}

/**
 * fullSlug = "<service slug>-<city slug>", so two services can build the same one
 * ("web" + "design-dhaka" and "web-design" + "dhaka"). A page that already owns the slug for
 * another service or city must not be overwritten (upsert) or silently skipped: refuse instead.
 */
async function assertNoSlugClash(pages: { fullSlug: string; serviceId: string; citySlug: string }[]) {
  if (!pages.length) return;
  const existing = await db
    .select({
      fullSlug: locationPages.fullSlug,
      serviceId: locationPages.serviceId,
      citySlug: locationPages.citySlug,
    })
    .from(locationPages)
    .where(
      inArray(
        locationPages.fullSlug,
        pages.map((p) => p.fullSlug),
      ),
    );
  const owner = new Map(existing.map((e) => [e.fullSlug, e]));
  const clashes = pages.filter((p) => {
    const e = owner.get(p.fullSlug);
    return e && (e.serviceId !== p.serviceId || e.citySlug !== p.citySlug);
  });
  if (clashes.length)
    throw new AppError(
      409,
      'SLUG_TAKEN',
      'Another service or city already has a city page at this address. Change the city slug.',
      clashes.map((p) => ({ path: 'citySlug', message: `${p.fullSlug} belongs to another city page` })),
    );
}

// GET /admin/locations?serviceId=&q=&page=&limit=&sortBy=updatedAt|cityName|fullSlug|countryCode&sortOrder=
r.get('/', validate('query', locationListQuery), async (c) => {
  const { page, limit, q, serviceId, sortBy, sortOrder } = c.req.valid('query');
  const conds: SQL[] = [];
  if (serviceId) conds.push(eq(locationPages.serviceId, serviceId));
  if (q) {
    conds.push(
      or(ilike(locationPages.fullSlug, likePattern(q)), ilike(locationPages.cityName, likePattern(q)))!,
    );
  }
  const where = conds.length ? and(...conds) : undefined;
  const [rows, totalRes] = await Promise.all([
    db
      .select({
        id: locationPages.id,
        serviceId: locationPages.serviceId,
        fullSlug: locationPages.fullSlug,
        cityName: locationPages.cityName,
        countryCode: locationPages.countryCode,
        localizedTitle: locationPages.localizedTitle,
        updatedAt: locationPages.updatedAt,
      })
      .from(locationPages)
      .where(where)
      .orderBy(...locationSort.orderBy(sortBy, sortOrder, locationPages.id))
      .limit(limit)
      .offset(offsetOf(page, limit)),
    db.select({ total: count() }).from(locationPages).where(where),
  ]);
  return c.json({ success: true, data: rows, meta: pageMeta(page, limit, totalRes[0]?.total ?? 0) });
});

r.get('/:id', validate('param', idParam), async (c) => {
  const [row] = await db
    .select()
    .from(locationPages)
    .where(eq(locationPages.id, c.req.valid('param').id));
  if (!row) throw notFound('Location page');
  return c.json({ success: true, data: row });
});

r.post('/', validate('json', createLocationSchema), async (c) => {
  const body = c.req.valid('json');
  const slugs = await serviceSlugMap([body.serviceId]);
  const svcSlug = slugs.get(body.serviceId);
  if (!svcSlug) throw badRequest('serviceId does not exist');
  const fullSlug = `${svcSlug}-${body.citySlug}`;
  await assertNoSlugClash([{ fullSlug, serviceId: body.serviceId, citySlug: body.citySlug }]);
  const [row] = await db
    .insert(locationPages)
    .values({
      ...body,
      fullSlug,
      localizedContentHtml: cleanHtml(body.localizedContentHtml),
    })
    .returning();
  return c.json({ success: true, data: row }, 201);
});

// BULK  POST /admin/locations/bulk  { mode: "skip" | "upsert", items: [...] }
// সব-বা-কিছুই-না: একটা item ভুল হলে কিছুই save হয় না
r.post('/bulk', validate('json', bulkLocationSchema), async (c) => {
  const { mode, items } = c.req.valid('json');
  const slugs = await serviceSlugMap([...new Set(items.map((i) => i.serviceId))]);

  const errors: { index: number; message: string }[] = [];
  const seen = new Set<string>();
  const values = items.flatMap((item, index) => {
    const svcSlug = slugs.get(item.serviceId);
    if (!svcSlug) {
      errors.push({ index, message: 'serviceId does not exist' });
      return [];
    }
    const fullSlug = `${svcSlug}-${item.citySlug}`;
    if (seen.has(fullSlug)) {
      errors.push({ index, message: `duplicate fullSlug in payload: ${fullSlug}` });
      return [];
    }
    seen.add(fullSlug);
    return [{ ...item, fullSlug, localizedContentHtml: cleanHtml(item.localizedContentHtml) }];
  });
  if (errors.length) throw badRequest('Some items are invalid — nothing was saved', errors);
  await assertNoSlugClash(values);

  const query = db.insert(locationPages).values(values);
  const rows =
    mode === 'upsert'
      ? await query
          .onConflictDoUpdate({
            target: locationPages.fullSlug,
            set: {
              cityName: sql`excluded.city_name`,
              countryCode: sql`excluded.country_code`,
              localizedTitle: sql`excluded.localized_title`,
              localizedContentHtml: sql`excluded.localized_content_html`,
              schemaJson: sql`excluded.schema_json`,
              seoMetadata: sql`excluded.seo_metadata`,
              updatedAt: sql`now()`,
            },
          })
          .returning({ id: locationPages.id })
      : await query
          .onConflictDoNothing({ target: locationPages.fullSlug })
          .returning({ id: locationPages.id });

  // upsert হলে আগে থেকে mapped page-গুলো revalidate
  if (mode === 'upsert') {
    const targets = await Promise.all(rows.map((row) => Revalidation.collect('LOCATION', row.id)));
    Revalidation.dispatch(Revalidation.merge(...targets), 'location.bulk-upsert');
  }

  return c.json(
    {
      success: true,
      data: { received: items.length, written: rows.length, skipped: items.length - rows.length, mode },
    },
    201,
  );
});

r.patch('/:id', validate('param', idParam), validate('json', updateLocationSchema), async (c) => {
  const { id } = c.req.valid('param');
  const body = c.req.valid('json');
  const [current] = await db.select().from(locationPages).where(eq(locationPages.id, id));
  if (!current) throw notFound('Location page');

  // service বা city বদলালে fullSlug-ও বদলায়
  const serviceId = body.serviceId ?? current.serviceId;
  const citySlug = body.citySlug ?? current.citySlug;
  const svcSlug = (await serviceSlugMap([serviceId])).get(serviceId);
  if (!svcSlug) throw badRequest('serviceId does not exist');

  const before = await Revalidation.collect('LOCATION', id);
  const [row] = await db
    .update(locationPages)
    .set({
      ...body,
      fullSlug: `${svcSlug}-${citySlug}`,
      ...(body.localizedContentHtml ? { localizedContentHtml: cleanHtml(body.localizedContentHtml) } : {}),
    })
    .where(eq(locationPages.id, id))
    .returning();
  const after = await Revalidation.collect('LOCATION', id);
  Revalidation.dispatch(Revalidation.merge(before, after), 'location.update');
  return c.json({ success: true, data: row });
});

r.delete('/:id', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const target = await Revalidation.collect('LOCATION', id);
  const deleted = await db.transaction(async (tx) => {
    await deleteMappings(tx, 'LOCATION', [id]);
    const [row] = await tx
      .delete(locationPages)
      .where(eq(locationPages.id, id))
      .returning({ id: locationPages.id });
    return row;
  });
  if (!deleted) throw notFound('Location page');
  Revalidation.dispatch(target, 'location.delete');
  return c.json({ success: true, data: { deleted: true } });
});

export default r;
