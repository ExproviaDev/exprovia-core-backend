import { Hono } from 'hono';
import { and, asc, eq, inArray, isNotNull } from 'drizzle-orm';
import { db } from '../../config/db';
import {
  CAREER_APPLICATION_STATUSES,
  careerEmailTemplates,
  users,
  type CareerApplicationStatus,
} from '../../db/schema';
import { notFound } from '../../lib/errors';
import { parseOr400, validate } from '../../lib/validate';
import { requireRole } from '../../middlewares/rbac';
import { careerTemplate, careerTemplates } from '../../services/careerEmailTemplate.service';
import {
  emailTemplateSchema,
  namedTemplateSchema,
  templateKeyParam,
} from '../../validators/careerApplication.validator';
import type { AppEnv } from '../../types';

/** The emails HR starts from (one set for every website): one per status, and the ones HR makes */
export const careerTemplatesRoute = new Hono<AppEnv>();
careerTemplatesRoute.use('*', requireRole('HR'));

const t = careerEmailTemplates;
const isStatus = (key: string): key is CareerApplicationStatus =>
  (CAREER_APPLICATION_STATUSES as readonly string[]).includes(key);

careerTemplatesRoute.get('/', async (c) => c.json({ success: true, data: await careerTemplates() }));

// POST /admin/careers/email-templates { name, subject, body }. A name already used is 409 (unique index)
careerTemplatesRoute.post('/', validate('json', namedTemplateSchema), async (c) => {
  const [row] = await db
    .insert(t)
    .values({ ...c.req.valid('json'), updatedBy: c.get('user').id })
    .returning({ id: t.id });
  return c.json({ success: true, data: await careerTemplate(row!.id) }, 201);
});

// PUT /admin/careers/email-templates/interview { subject, body }, or /<id> { name, subject, body }
careerTemplatesRoute.put('/:key', validate('param', templateKeyParam), async (c) => {
  const { key } = c.req.valid('param');
  const json: unknown = await c.req.json().catch(() => null);
  const who = { updatedBy: c.get('user').id, updatedAt: new Date() };
  if (isStatus(key)) {
    const set = { ...parseOr400(emailTemplateSchema, json), ...who };
    await db
      .insert(t)
      .values({ status: key, ...set })
      .onConflictDoUpdate({ target: t.status, set });
  } else {
    const set = { ...parseOr400(namedTemplateSchema, json), ...who };
    const [row] = await db
      .update(t)
      .set(set)
      .where(and(eq(t.id, key), isNotNull(t.name)))
      .returning({ id: t.id });
    if (!row) throw notFound('Template');
  }
  return c.json({ success: true, data: await careerTemplate(key) });
});

// DELETE /admin/careers/email-templates/interview → back to the default text; /<id> → gone.
// Emails already sent keep their own text.
careerTemplatesRoute.delete('/:key', validate('param', templateKeyParam), async (c) => {
  const { key } = c.req.valid('param');
  if (isStatus(key)) await db.delete(t).where(eq(t.status, key));
  else {
    const [row] = await db
      .delete(t)
      .where(and(eq(t.id, key), isNotNull(t.name)))
      .returning({ id: t.id });
    if (!row) throw notFound('Template');
  }
  return c.json({ success: true, data: { deleted: true } });
});

/** Who may read applications, so who one can be given to. /admin/users is for super admins only */
export const careerReviewersRoute = new Hono<AppEnv>();
careerReviewersRoute.use('*', requireRole('HR'));

careerReviewersRoute.get('/', async (c) => {
  const rows = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(and(eq(users.isActive, true), inArray(users.role, ['HR', 'SUPER_ADMIN'])))
    .orderBy(asc(users.name), asc(users.id));
  return c.json({ success: true, data: rows });
});
