import { Hono } from 'hono';
import { and, count, desc, eq, getTableColumns, ilike, inArray, or, sql } from 'drizzle-orm';
import { db } from '../../config/db';
import { env } from '../../config/env';
import {
  emailCampaignRecipients as recipients,
  emailCampaigns,
  emailSuppressions,
  emailTemplates,
  leads,
  type RecipientStatus,
} from '../../db/schema';
import { AppError, notFound } from '../../lib/errors';
import { likePattern, paginationQuery } from '../../lib/pagination';
import { keyOf, keysetPage, keysOf } from '../../lib/keyset';
import { validate } from '../../lib/validate';
import { requireRole } from '../../middlewares/rbac';
import { CampaignSender, marketingMail } from '../../services/campaignSender.service';
import { renderEmail, SAMPLE_PERSON } from '../../services/emailTemplate.service';
import { leadFilters, type LeadFilter } from '../../services/leadFilters';
import { canEmail } from '../../services/suppression.service';
import { idParam } from '../../validators/common.validator';
import {
  audienceSchema,
  createCampaignSchema,
  recipientListQuery,
  recipientParam,
  templateSchema,
  testEmailSchema,
} from '../../validators/email.validator';
import type { AppEnv } from '../../types';

const r = new Hono<AppEnv>();
r.use('*', requireRole('LEAD_MANAGER'));

const sendingOff = () =>
  new AppError(
    409,
    'EMAIL_SENDING_OFF',
    'Email sending is off: set RESEND_API_KEY and MARKETING_FROM on the server',
  );

// GET /admin/email/status — what works now, so the dashboard can say why "Send" is off
r.get('/status', (c) =>
  c.json({
    success: true,
    data: {
      sending: marketingMail.enabled(),
      webhook: marketingMail.webhookEnabled(),
      from: env.MARKETING_FROM ?? null,
    },
  }),
);

/* ───────── Templates ───────── */

r.get('/templates', async (c) => {
  const rows = await db
    .select({
      id: emailTemplates.id,
      name: emailTemplates.name,
      subject: emailTemplates.subject,
      updatedAt: emailTemplates.updatedAt,
    })
    .from(emailTemplates)
    .orderBy(desc(emailTemplates.updatedAt));
  return c.json({ success: true, data: rows });
});

// POST /admin/email/templates/preview — the email as Alex Morgan would see it (also for unsaved changes)
// Must stay above /templates/:id.
r.post('/templates/preview', validate('json', templateSchema), (c) => {
  const mail = renderEmail(c.req.valid('json'), SAMPLE_PERSON, '#unsubscribe');
  return c.json({ success: true, data: mail });
});

r.post('/templates', validate('json', templateSchema), async (c) => {
  const [row] = await db.insert(emailTemplates).values(c.req.valid('json')).returning();
  return c.json({ success: true, data: row }, 201);
});

r.get('/templates/:id', validate('param', idParam), async (c) => {
  const [row] = await db
    .select()
    .from(emailTemplates)
    .where(eq(emailTemplates.id, c.req.valid('param').id));
  if (!row) throw notFound('Template');
  return c.json({ success: true, data: row });
});

r.put('/templates/:id', validate('param', idParam), validate('json', templateSchema), async (c) => {
  const [row] = await db
    .update(emailTemplates)
    .set(c.req.valid('json'))
    .where(eq(emailTemplates.id, c.req.valid('param').id))
    .returning();
  if (!row) throw notFound('Template');
  return c.json({ success: true, data: row });
});

// Campaigns keep their own copy, so a template can go even after it was sent
r.delete('/templates/:id', validate('param', idParam), async (c) => {
  const [row] = await db
    .delete(emailTemplates)
    .where(eq(emailTemplates.id, c.req.valid('param').id))
    .returning({ id: emailTemplates.id });
  if (!row) throw notFound('Template');
  return c.json({ success: true, data: row });
});

// POST /admin/email/templates/:id/test { to } — one copy, subject starts with [Test]
r.post('/templates/:id/test', validate('param', idParam), validate('json', testEmailSchema), async (c) => {
  if (!marketingMail.enabled()) throw sendingOff();
  const [t] = await db
    .select()
    .from(emailTemplates)
    .where(eq(emailTemplates.id, c.req.valid('param').id));
  if (!t) throw notFound('Template');
  const mail = renderEmail(t, SAMPLE_PERSON, `${env.publicApiUrl}/api/v1/email/unsubscribe/test`);
  const res = await marketingMail.sendBatch(
    [{ to: c.req.valid('json').to, ...mail, subject: `[Test] ${mail.subject}` }],
    `test-${crypto.randomUUID()}`,
  );
  if (!res.ok) throw new AppError(502, 'EMAIL_FAILED', `Resend did not send it: ${res.message}`);
  return c.json({ success: true, data: { sent: true } });
});

/* ───────── Who gets a campaign ───────── */

/** The leads picked on the list page: the ticked rows, or everyone matching the filters */
const picked = (a: { leadIds?: string[]; filter?: LeadFilter }) =>
  a.leadIds ? inArray(leads.id, a.leadIds) : leadFilters(a.filter ?? {});

/** One row per address (newest lead wins), only leads that may get promotional email */
const audience = (a: { leadIds?: string[]; filter?: LeadFilter }) =>
  db
    .selectDistinctOn([leads.email], {
      leadId: leads.id,
      email: sql<string>`${leads.email}`, // canEmail() leaves out leads without one
      fullName: leads.fullName,
    })
    .from(leads)
    .where(and(picked(a), canEmail()))
    .orderBy(leads.email, desc(leads.createdAt));

// POST /admin/email/campaigns/count { leadIds | filter } — "120 of 150 picked can get it"
r.post('/campaigns/count', validate('json', audienceSchema), async (c) => {
  const a = c.req.valid('json');
  const [[picks], people] = await Promise.all([
    db.select({ n: count() }).from(leads).where(picked(a)),
    audience(a),
  ]);
  return c.json({ success: true, data: { picked: picks?.n ?? 0, canEmail: people.length } });
});

/* ───────── Campaigns ───────── */

/** QUEUED / SENT / … counts for these campaigns */
async function countsFor(ids: string[]) {
  const out = new Map<string, Partial<Record<RecipientStatus, number>> & { total: number }>();
  if (!ids.length) return out;
  const rows = await db
    .select({ id: recipients.campaignId, status: recipients.status, n: count() })
    .from(recipients)
    .where(inArray(recipients.campaignId, ids))
    .groupBy(recipients.campaignId, recipients.status);
  for (const row of rows) {
    const c = out.get(row.id) ?? { total: 0 };
    c[row.status] = row.n;
    c.total += row.n;
    out.set(row.id, c);
  }
  return out;
}

// POST /admin/email/campaigns { templateId, name?, leadIds | filter } — makes it and starts sending
r.post('/campaigns', validate('json', createCampaignSchema), async (c) => {
  if (!marketingMail.enabled()) throw sendingOff();
  const { templateId, name, ...a } = c.req.valid('json');
  const [t] = await db.select().from(emailTemplates).where(eq(emailTemplates.id, templateId));
  if (!t) throw notFound('Template');
  const people = await audience(a);
  if (!people.length) {
    throw new AppError(
      422,
      'NO_RECIPIENTS',
      'None of these leads can get this email: they did not tick the box, or they unsubscribed',
    );
  }

  const campaign = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(emailCampaigns)
      .values({
        templateId: t.id,
        name: name ?? t.name,
        subject: t.subject,
        preheader: t.preheader,
        heading: t.heading,
        body: t.body,
        ctaLabel: t.ctaLabel,
        ctaHref: t.ctaHref,
        footerAddress: t.footerAddress,
        createdBy: c.get('user').id,
      })
      .returning();
    for (let i = 0; i < people.length; i += 1000) {
      await tx
        .insert(recipients)
        .values(people.slice(i, i + 1000).map((p) => ({ ...p, campaignId: row!.id })));
    }
    return row!;
  });

  void CampaignSender.start(campaign.id);
  return c.json({ success: true, data: { ...campaign, recipients: people.length } }, 201);
});

const campaignSpec = {
  sig: 'email-campaigns',
  keys: [keyOf(emailCampaigns.createdAt, 'desc'), keyOf(emailCampaigns.id, 'desc')],
};
r.get('/campaigns', validate('query', paginationQuery), async (c) => {
  const q = c.req.valid('query');
  const [page, [total]] = await Promise.all([
    keysetPage(campaignSpec, q, (p) =>
      db
        .select({ ...getTableColumns(emailCampaigns), __key: keysOf(campaignSpec) })
        .from(emailCampaigns)
        .where(p.where)
        .orderBy(...p.orderBy)
        .limit(p.limit),
    ),
    db.select({ n: count() }).from(emailCampaigns),
  ]);
  const counts = await countsFor(page.data.map((r) => r.id));
  return c.json({
    success: true,
    data: page.data.map((r) => ({ ...r, counts: counts.get(r.id) ?? { total: 0 } })),
    meta: { limit: q.limit, total: total?.n ?? 0, ...page.cursors },
  });
});

async function campaignOr404(id: string) {
  const [row] = await db.select().from(emailCampaigns).where(eq(emailCampaigns.id, id));
  if (!row) throw notFound('Campaign');
  return row;
}

r.get('/campaigns/:id', validate('param', idParam), async (c) => {
  const row = await campaignOr404(c.req.valid('param').id);
  const counts = await countsFor([row.id]);
  return c.json({
    success: true,
    data: { ...row, counts: counts.get(row.id) ?? { total: 0 }, running: CampaignSender.isRunning(row.id) },
  });
});

// GET /admin/email/campaigns/:id/recipients?status=FAILED&q=&page=
r.get(
  '/campaigns/:id/recipients',
  validate('param', idParam),
  validate('query', recipientListQuery),
  async (c) => {
    const { id } = c.req.valid('param');
    const q = c.req.valid('query');
    await campaignOr404(id);
    const where = and(
      eq(recipients.campaignId, id),
      q.status ? eq(recipients.status, q.status) : undefined,
      q.q
        ? or(ilike(recipients.email, likePattern(q.q)), ilike(recipients.fullName, likePattern(q.q)))
        : undefined,
    );
    const spec = {
      sig: 'email-recipients',
      keys: [keyOf(recipients.email, 'asc'), keyOf(recipients.id, 'asc')],
    };
    const [page, [total]] = await Promise.all([
      keysetPage(spec, q, (p) =>
        db
          .select({
            __key: keysOf(spec),
            id: recipients.id,
            leadId: recipients.leadId,
            email: recipients.email,
            fullName: recipients.fullName,
            status: recipients.status,
            attempts: recipients.attempts,
            error: recipients.error,
            sentAt: recipients.sentAt,
            updatedAt: recipients.updatedAt,
          })
          .from(recipients)
          .where(and(where, p.where))
          .orderBy(...p.orderBy)
          .limit(p.limit),
      ),
      db.select({ n: count() }).from(recipients).where(where),
    ]);
    return c.json({
      success: true,
      data: page.data,
      meta: { limit: q.limit, total: total?.n ?? 0, ...page.cursors },
    });
  },
);

// POST /admin/email/campaigns/:id/retry — sends FAILED ones again (and any left QUEUED when sending stopped)
r.post('/campaigns/:id/retry', validate('param', idParam), async (c) => {
  if (!marketingMail.enabled()) throw sendingOff();
  const { id } = c.req.valid('param');
  await campaignOr404(id);
  if (CampaignSender.isRunning(id))
    throw new AppError(409, 'CAMPAIGN_RUNNING', 'This campaign is still sending');
  const rows = await db
    .update(recipients)
    .set({ status: 'QUEUED', error: null })
    .where(and(eq(recipients.campaignId, id), inArray(recipients.status, ['FAILED', 'QUEUED'])))
    .returning({ id: recipients.id });
  if (!rows.length) throw new AppError(409, 'NOTHING_TO_RETRY', 'Nothing failed in this campaign');
  void CampaignSender.start(id);
  return c.json({ success: true, data: { queued: rows.length } }, 202);
});

// POST /admin/email/campaigns/:id/recipients/:rid/resend — this one person again
r.post('/campaigns/:id/recipients/:rid/resend', validate('param', recipientParam), async (c) => {
  if (!marketingMail.enabled()) throw sendingOff();
  const { id, rid } = c.req.valid('param');
  const [row] = await db
    .select({ status: recipients.status, email: recipients.email })
    .from(recipients)
    .where(and(eq(recipients.id, rid), eq(recipients.campaignId, id)));
  if (!row) throw notFound('Recipient');
  if (row.status === 'QUEUED') throw new AppError(409, 'ALREADY_QUEUED', 'It is already waiting to be sent');
  const [blocked] = await db
    .select({ reason: emailSuppressions.reason })
    .from(emailSuppressions)
    .where(eq(emailSuppressions.email, row.email));
  if (blocked || row.status === 'BOUNCED' || row.status === 'COMPLAINED') {
    throw new AppError(
      409,
      'SUPPRESSED',
      'This address unsubscribed, bounced or marked the email as spam, so it cannot get it again',
    );
  }
  await db
    .update(recipients)
    .set({ status: 'QUEUED', error: null, resendId: null })
    .where(eq(recipients.id, rid));
  void CampaignSender.start(id);
  return c.json({ success: true, data: { queued: 1 } }, 202);
});

export default r;
