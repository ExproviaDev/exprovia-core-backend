import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { careerFormSettings, sites } from '../../db/schema';
import { db } from '../../config/db';
import { AppError, notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { requireRole } from '../../middlewares/rbac';
import { refreshCareerForm } from '../../services/careerRevalidation';
import { questionsForAdmin, replaceQuestions } from '../../services/careerJobRows.service';
import {
  addConsentVersion,
  consentHistory,
  currentConsent,
  formForAdmin,
  replaceFormFields,
} from '../../services/careerForm.service';
import { questionsSchema } from '../../validators/career.validator';
import {
  consentSchema,
  formFieldsSchema,
  formSettingsSchema,
  siteIdParam,
} from '../../validators/careerForm.validator';
import type { AppEnv } from '../../types';

// The application form of one website: its texts, its 7 usual fields, its own questions and consent
const r = new Hono<AppEnv>();
r.use('*', requireRole('HR'));

/** 400 VALIDATION_ERROR on one field, the way validate() reports it */
const fieldError = (path: string, message: string) =>
  new AppError(400, 'VALIDATION_ERROR', message, [{ path, message }]);

async function assertSite(siteId: string) {
  const [site] = await db.select({ id: sites.id }).from(sites).where(eq(sites.id, siteId));
  if (!site) throw notFound('Website');
}

/** The form exists (its texts row), so the website can show it */
const ensureForm = (siteId: string) => db.insert(careerFormSettings).values({ siteId }).onConflictDoNothing();

// GET /admin/careers/form/:siteId — texts, fields (the defaults until saved), the CV rules, consent and its history
r.get('/:siteId', validate('param', siteIdParam), async (c) => {
  const { siteId } = c.req.valid('param');
  await assertSite(siteId);
  const [form, questions] = await Promise.all([formForAdmin(siteId), questionsForAdmin({ siteId })]);
  return c.json({ success: true, data: { ...form, questions } });
});

// PATCH /admin/careers/form/:siteId — the CV and thank-you texts, open applications, the hiring email
r.patch('/:siteId', validate('param', siteIdParam), validate('json', formSettingsSchema), async (c) => {
  const { siteId } = c.req.valid('param');
  const body = c.req.valid('json');
  await assertSite(siteId);
  await db
    .insert(careerFormSettings)
    .values({ siteId, ...body })
    .onConflictDoUpdate({ target: careerFormSettings.siteId, set: { ...body, updatedAt: new Date() } });
  await refreshCareerForm(siteId, 'career-form.update');
  return c.json({ success: true, data: await formForAdmin(siteId) });
});

// PUT /admin/careers/form/:siteId/fields { items } — all 7 fields, each once, in the form's order
r.put('/:siteId/fields', validate('param', siteIdParam), validate('json', formFieldsSchema), async (c) => {
  const { siteId } = c.req.valid('param');
  const { items } = c.req.valid('json');
  await assertSite(siteId);
  await db.transaction(async (tx) => {
    await replaceFormFields(tx, siteId, items);
  });
  await ensureForm(siteId);
  await refreshCareerForm(siteId, 'career-form.fields');
  return c.json({ success: true, data: { items } });
});

// PUT /admin/careers/form/:siteId/questions { items } — the questions on every application of this website
r.put('/:siteId/questions', validate('param', siteIdParam), validate('json', questionsSchema), async (c) => {
  const { siteId } = c.req.valid('param');
  const { items } = c.req.valid('json');
  await assertSite(siteId);
  await db.transaction((tx) => replaceQuestions(tx, { siteId }, items));
  await ensureForm(siteId);
  await refreshCareerForm(siteId, 'career-form.questions');
  return c.json({ success: true, data: { items: await questionsForAdmin({ siteId }) } });
});

// GET /admin/careers/form/:siteId/consent — every version, newest first
r.get('/:siteId/consent', validate('param', siteIdParam), async (c) => {
  const { siteId } = c.req.valid('param');
  await assertSite(siteId);
  return c.json({ success: true, data: await consentHistory(siteId) });
});

// POST /admin/careers/form/:siteId/consent { text } — a new version; the old ones stay as they were
r.post('/:siteId/consent', validate('param', siteIdParam), validate('json', consentSchema), async (c) => {
  const { siteId } = c.req.valid('param');
  const { text } = c.req.valid('json');
  await assertSite(siteId);
  const now = await currentConsent(siteId);
  if (now?.text === text)
    throw fieldError('text', 'This is the same as the current version: change the text first');
  const row = await addConsentVersion(siteId, text, c.get('user').id);
  await ensureForm(siteId);
  await refreshCareerForm(siteId, 'career-form.consent');
  return c.json({ success: true, data: row }, 201);
});

export default r;
