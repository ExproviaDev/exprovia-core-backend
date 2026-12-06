import { Hono } from 'hono';
import { count, eq, ilike, or } from 'drizzle-orm';
import { db } from '../../config/db';
import { caseStudies } from '../../db/schema';
import { notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { cleanHtml } from '../../lib/html';
import { likePattern, offsetOf, pageMeta } from '../../lib/pagination';
import { requireRole } from '../../middlewares/rbac';
import { idParam } from '../../validators/common.validator';
import {
  caseStudyListQuery,
  caseStudySort,
  createCaseStudySchema,
  updateCaseStudySchema,
} from '../../validators/content.validator';
import { deleteMappings } from '../../services/entity.service';
import { Revalidation } from '../../services/revalidation.service';
import type { AppEnv } from '../../types';

const r = new Hono<AppEnv>();
r.use('*', requireRole('CONTENT_WRITER'));

// LIST  GET /admin/case-studies?page=1&limit=20&q=acme&sortBy=clientName&sortOrder=asc
r.get('/', validate('query', caseStudyListQuery), async (c) => {
  const { page, limit, q, sortBy, sortOrder } = c.req.valid('query');
  const where = q
    ? or(
        ilike(caseStudies.title, likePattern(q)),
        ilike(caseStudies.slug, likePattern(q)),
        ilike(caseStudies.clientName, likePattern(q)),
      )
    : undefined;
  const [rows, totalRes] = await Promise.all([
    db
      .select({
        id: caseStudies.id,
        slug: caseStudies.slug,
        title: caseStudies.title,
        clientName: caseStudies.clientName,
        summary: caseStudies.summary,
        updatedAt: caseStudies.updatedAt,
      })
      .from(caseStudies)
      .where(where)
      .orderBy(...caseStudySort.orderBy(sortBy, sortOrder, caseStudies.id))
      .limit(limit)
      .offset(offsetOf(page, limit)),
    db.select({ total: count() }).from(caseStudies).where(where),
  ]);
  return c.json({ success: true, data: rows, meta: pageMeta(page, limit, totalRes[0]?.total ?? 0) });
});

r.get('/:id', validate('param', idParam), async (c) => {
  const [row] = await db
    .select()
    .from(caseStudies)
    .where(eq(caseStudies.id, c.req.valid('param').id));
  if (!row) throw notFound('Case study');
  return c.json({ success: true, data: row });
});

// CREATE — নতুন case study কোনো site-এ mapped না, তাই revalidation লাগে না
r.post('/', validate('json', createCaseStudySchema), async (c) => {
  const body = c.req.valid('json');
  const [row] = await db
    .insert(caseStudies)
    .values({ ...body, fullContentHtml: cleanHtml(body.fullContentHtml) })
    .returning();
  return c.json({ success: true, data: row }, 201);
});

r.patch('/:id', validate('param', idParam), validate('json', updateCaseStudySchema), async (c) => {
  const { id } = c.req.valid('param');
  const body = c.req.valid('json');
  const before = await Revalidation.collect('CASE_STUDY', id);
  const [row] = await db
    .update(caseStudies)
    .set({ ...body, ...(body.fullContentHtml ? { fullContentHtml: cleanHtml(body.fullContentHtml) } : {}) })
    .where(eq(caseStudies.id, id))
    .returning();
  if (!row) throw notFound('Case study');
  const after = await Revalidation.collect('CASE_STUDY', id);
  Revalidation.dispatch(Revalidation.merge(before, after), 'case_study.update');
  return c.json({ success: true, data: row });
});

// DELETE — case study + সব site-এর mapping
r.delete('/:id', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const target = await Revalidation.collect('CASE_STUDY', id); // delete-এর আগে!
  const deleted = await db.transaction(async (tx) => {
    await deleteMappings(tx, 'CASE_STUDY', [id]);
    const [row] = await tx
      .delete(caseStudies)
      .where(eq(caseStudies.id, id))
      .returning({ id: caseStudies.id });
    return row;
  });
  if (!deleted) throw notFound('Case study');
  Revalidation.dispatch(target, 'case_study.delete');
  return c.json({ success: true, data: { deleted: true } });
});

export default r;
