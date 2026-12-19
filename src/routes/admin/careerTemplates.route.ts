import { Hono } from 'hono';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { db } from '../../config/db';
import { careerEmailTemplates, users } from '../../db/schema';
import { validate } from '../../lib/validate';
import { requireRole } from '../../middlewares/rbac';
import { careerTemplates } from '../../services/careerEmailTemplate.service';
import { emailTemplateSchema, templateStatusParam } from '../../validators/careerApplication.validator';
import type { AppEnv } from '../../types';

/** The status email texts HR starts from (one set for every website) */
export const careerTemplatesRoute = new Hono<AppEnv>();
careerTemplatesRoute.use('*', requireRole('HR'));

careerTemplatesRoute.get('/', async (c) => c.json({ success: true, data: await careerTemplates() }));

// PUT /admin/careers/email-templates/interview { subject, body }
careerTemplatesRoute.put(
  '/:status',
  validate('param', templateStatusParam),
  validate('json', emailTemplateSchema),
  async (c) => {
    const { status } = c.req.valid('param');
    const set = { ...c.req.valid('json'), updatedBy: c.get('user').id, updatedAt: new Date() };
    await db
      .insert(careerEmailTemplates)
      .values({ status, ...set })
      .onConflictDoUpdate({ target: careerEmailTemplates.status, set });
    const row = (await careerTemplates()).find((t) => t.status === status);
    return c.json({ success: true, data: row });
  },
);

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
