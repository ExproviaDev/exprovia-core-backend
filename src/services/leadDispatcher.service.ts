import { and, eq, gt, isNull, or } from 'drizzle-orm';
import { db } from '../config/db';
import { env } from '../config/env';
import { resend } from '../config/resend';
import { leads, sites, type Lead } from '../db/schema';
import { escapeHtml } from '../lib/html';

/** The sales email. Everything from the lead is escaped, the extra field names too. */
export function leadEmail(lead: Lead, siteName: string) {
  const subject = `[New Lead - ${siteName}] ${lead.fullName}`.replace(/[\r\n]+/g, ' ');
  const row = (label: string, value: string | null) =>
    `<p><strong>${escapeHtml(label)}:</strong> ${escapeHtml(value ?? 'N/A')}</p>`;
  const extras = lead.extraFields
    ? Object.entries(lead.extraFields)
        .map(([k, v]) => row(k, String(v)))
        .join('')
    : '';
  const html = [
    row('Site', siteName),
    row('Name', lead.fullName),
    row('Email', lead.email),
    row('Phone', lead.phone),
    row('Interested in', lead.serviceInterest),
    row('Goal', lead.goal),
    row('Budget', lead.budget),
    ...(lead.projectType ? [row('Project type', lead.projectType)] : []),
    `<p><strong>Message:</strong><br>${escapeHtml(lead.message).replace(/\n/g, '<br>')}</p>`,
    row('Source URL', lead.sourcePageUrl),
    extras,
  ].join('');
  return { subject, html };
}

async function sendNotification(lead: Lead, siteName: string): Promise<boolean> {
  const { subject, html } = leadEmail(lead, siteName);
  if (!resend) {
    // In production a missing key is a fault, not dev mode: leave notifiedAt empty so the
    // lead is sent once the key is set (recoverPending), instead of marking it as sent.
    if (env.isProd) {
      console.error('[lead] RESEND_API_KEY is not set: lead email not sent', lead.id);
      return false;
    }
    console.info(`[dev-mail] to=${env.LEAD_NOTIFY_TO} subject="${subject}"`);
    return true;
  }
  const { error } = await resend.emails.send({
    from: env.LEAD_NOTIFY_FROM,
    to: env.LEAD_NOTIFY_TO.split(',').map((s) => s.trim()),
    ...(lead.email ? { replyTo: lead.email } : {}), // sales can reply straight to the customer
    subject,
    html,
  });
  if (error) {
    console.error('[lead] resend error', lead.id, error);
    return false;
  }
  return true;
}

async function syncCrm(lead: Lead, siteName: string) {
  if (!env.CRM_WEBHOOK_URL) {
    await db.update(leads).set({ thirdPartySyncStatus: 'SKIPPED' }).where(eq(leads.id, lead.id));
    return;
  }
  const at = new Date().toISOString();
  try {
    const res = await fetch(env.CRM_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: 'lead.created',
        siteName,
        lead: {
          id: lead.id,
          fullName: lead.fullName,
          email: lead.email,
          phone: lead.phone,
          serviceInterest: lead.serviceInterest,
          goal: lead.goal,
          budget: lead.budget,
          projectType: lead.projectType,
          message: lead.message,
          sourcePageUrl: lead.sourcePageUrl,
          extraFields: lead.extraFields,
          createdAt: lead.createdAt,
        },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.text()).slice(0, 1000);
    await db
      .update(leads)
      .set({
        thirdPartySyncStatus: res.ok ? 'SYNCED' : 'FAILED',
        thirdPartyLogs: { at, status: res.status, body },
      })
      .where(eq(leads.id, lead.id));
  } catch (e) {
    // JSON.stringify(err) gives {} — so keep the message on its own
    await db
      .update(leads)
      .set({
        thirdPartySyncStatus: 'FAILED',
        thirdPartyLogs: { at, error: e instanceof Error ? e.message : String(e) },
      })
      .where(eq(leads.id, lead.id));
  }
}

// Leads being processed right now. A retry or the restart recovery may ask for the same lead
// while it is still running; without this the email or the CRM call could go out twice.
// (One container for now — with two, this needs a DB claim or Redis.)
const inFlight = new Map<string, Promise<void>>();

export const LeadDispatcher = {
  /** Runs in the background after the response is sent */
  dispatch(leadId: string) {
    setTimeout(() => {
      LeadDispatcher.process(leadId).catch((err) => console.error('[lead] process failed', leadId, err));
    }, 0);
  },

  /** Email once (notifiedAt), then the CRM if still PENDING. A second call while one runs waits for it. */
  process(leadId: string): Promise<void> {
    const running = inFlight.get(leadId);
    if (running) return running;
    const job = processOnce(leadId).finally(() => inFlight.delete(leadId));
    inFlight.set(leadId, job);
    return job;
  },

  /** After a server restart: run the unfinished leads of the last 2 days again */
  async recoverPending() {
    const since = new Date(Date.now() - 2 * 24 * 3600 * 1000);
    const rows = await db
      .select({ id: leads.id })
      .from(leads)
      .where(
        and(
          gt(leads.createdAt, since),
          or(isNull(leads.notifiedAt), eq(leads.thirdPartySyncStatus, 'PENDING')),
        ),
      )
      .limit(200);
    for (const r of rows)
      await LeadDispatcher.process(r.id).catch((e) => console.error('[lead] recover', r.id, e));
    if (rows.length) console.info(`[lead] recovered ${rows.length} pending leads`);
    return rows.length;
  },
};

async function processOnce(leadId: string) {
  const [row] = await db
    .select({ lead: leads, siteName: sites.name })
    .from(leads)
    .innerJoin(sites, eq(sites.id, leads.sourceSiteId))
    .where(eq(leads.id, leadId))
    .limit(1);
  if (!row) return;
  const { lead, siteName } = row;
  if (!lead.notifiedAt && (await sendNotification(lead, siteName))) {
    await db.update(leads).set({ notifiedAt: new Date() }).where(eq(leads.id, leadId));
  }
  if (lead.thirdPartySyncStatus === 'PENDING') {
    await syncCrm(lead, siteName);
  }
}
