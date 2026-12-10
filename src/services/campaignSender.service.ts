import { and, asc, count, eq, inArray } from 'drizzle-orm';
import { db } from '../config/db';
import { env } from '../config/env';
import { resend } from '../config/resend';
import {
  emailCampaignRecipients as recipients,
  emailCampaigns,
  emailSuppressions,
  leads,
  sites,
} from '../db/schema';
import { sha256 } from '../lib/crypto';
import { unsubscribeUrl } from '../routes/email/unsubscribe.route';
import { renderEmail, unsubscribeHeaders } from './emailTemplate.service';

export type OutgoingEmail = {
  to: string;
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
};
export type BatchResult = { ok: true; ids: string[] } | { ok: false; message: string; retryAfterMs?: number };

/**
 * Sends promotional email through Resend. One object, so tests can swap `enabled` and `sendBatch`
 * and never call Resend.
 */
export const marketingMail = {
  /** Both the key and the sender address are set */
  enabled: (): boolean => Boolean(resend && env.MARKETING_FROM),
  webhookEnabled: (): boolean => Boolean(env.RESEND_WEBHOOK_SECRET),

  async sendBatch(emails: OutgoingEmail[], idempotencyKey: string): Promise<BatchResult> {
    if (!resend || !env.MARKETING_FROM) return { ok: false, message: 'Email sending is off' };
    const { data, error } = await resend.batch.send(
      emails.map((e) => ({
        from: env.MARKETING_FROM!,
        ...(env.MARKETING_REPLY_TO ? { replyTo: env.MARKETING_REPLY_TO } : {}),
        ...e,
      })),
      { idempotencyKey },
    );
    if (error || !data) {
      return {
        ok: false,
        message: error?.message ?? 'No answer from Resend',
        retryAfterMs: error?.name === 'rate_limit_exceeded' ? 1500 : undefined,
      };
    }
    return { ok: true, ids: data.data.map((d) => d.id) };
  },
};

const BATCH = 100; // Resend's batch limit
const PAUSE_MS = () => (env.isTest ? 0 : 600); // stay under Resend's 2 requests a second
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Campaigns being sent right now: a second "send" or "retry" waits for the running one
const running = new Map<string, Promise<void>>();

export const CampaignSender = {
  /** Sends every QUEUED recipient of the campaign, in the background */
  start(campaignId: string): Promise<void> {
    const now = running.get(campaignId);
    if (now) return now;
    const job = run(campaignId)
      .catch((e) => console.error('[campaign] send failed', campaignId, e))
      .finally(() => running.delete(campaignId));
    running.set(campaignId, job);
    return job;
  },
  isRunning: (campaignId: string) => running.has(campaignId),

  /**
   * After a restart or deploy: a campaign still marked SENDING lost its in-memory job, so start it
   * again. Only QUEUED recipients are sent, so nobody gets the email twice.
   */
  async resumeStuck(): Promise<number> {
    const rows = await db
      .select({ id: emailCampaigns.id })
      .from(emailCampaigns)
      .where(eq(emailCampaigns.status, 'SENDING'));
    const stuck = rows.filter((r) => !running.has(r.id));
    for (const r of stuck) await CampaignSender.start(r.id);
    if (stuck.length) console.info(`[campaign] resumed ${stuck.length} campaigns left in SENDING`);
    return stuck.length;
  },
};

async function run(campaignId: string) {
  const [campaign] = await db.select().from(emailCampaigns).where(eq(emailCampaigns.id, campaignId));
  if (!campaign) return;
  await db
    .update(emailCampaigns)
    .set({ status: 'SENDING', finishedAt: null })
    .where(eq(emailCampaigns.id, campaignId));

  while (marketingMail.enabled()) {
    const rows = await db
      .select({
        id: recipients.id,
        email: recipients.email,
        fullName: recipients.fullName,
        attempts: recipients.attempts,
        token: leads.unsubscribeToken,
        company: leads.company,
        siteName: sites.name,
      })
      .from(recipients)
      .leftJoin(leads, eq(leads.id, recipients.leadId))
      .leftJoin(sites, eq(sites.id, leads.sourceSiteId))
      .where(and(eq(recipients.campaignId, campaignId), eq(recipients.status, 'QUEUED')))
      .orderBy(asc(recipients.id))
      .limit(BATCH);
    if (!rows.length) break;

    // someone may have unsubscribed (or bounced) after the campaign was made
    const blocked = new Set(
      (
        await db
          .select({ email: emailSuppressions.email })
          .from(emailSuppressions)
          .where(
            inArray(
              emailSuppressions.email,
              rows.map((r) => r.email),
            ),
          )
      ).map((s) => s.email),
    );
    const skip = rows.filter((r) => blocked.has(r.email) || !r.token);
    if (skip.length) {
      await db
        .update(recipients)
        .set({ status: 'SKIPPED', error: 'Unsubscribed, bounced or the lead was deleted' })
        .where(
          inArray(
            recipients.id,
            skip.map((r) => r.id),
          ),
        );
    }
    const send = rows.filter((r) => !blocked.has(r.email) && r.token);
    if (!send.length) continue;

    const emails: OutgoingEmail[] = send.map((r) => {
      const url = unsubscribeUrl(env.publicApiUrl, r.token!);
      const mail = renderEmail(
        campaign,
        { fullName: r.fullName, company: r.company, siteName: r.siteName ?? '' },
        url,
      );
      return { to: r.email, ...mail, headers: unsubscribeHeaders(url) };
    });
    // the same rows on the same attempt get the same key, so Resend never sends them twice
    const key = `campaign-${sha256(send.map((r) => `${r.id}:${r.attempts}`).join(','))}`;

    let result = await marketingMail.sendBatch(emails, key);
    if (!result.ok && result.retryAfterMs) {
      await sleep(result.retryAfterMs);
      result = await marketingMail.sendBatch(emails, key);
    }

    await db.transaction(async (tx) => {
      for (const [i, r] of send.entries()) {
        await tx
          .update(recipients)
          .set(
            result.ok
              ? {
                  status: 'SENT',
                  resendId: result.ids[i] ?? null,
                  sentAt: new Date(),
                  error: null,
                  attempts: r.attempts + 1,
                }
              : { status: 'FAILED', error: result.message.slice(0, 1000), attempts: r.attempts + 1 },
          )
          .where(eq(recipients.id, r.id));
      }
    });
    await sleep(PAUSE_MS());
  }

  const [left] = await db
    .select({ n: count() })
    .from(recipients)
    .where(and(eq(recipients.campaignId, campaignId), eq(recipients.status, 'QUEUED')));
  // still QUEUED = sending was turned off midway; "Retry" picks them up later
  if (!left?.n) {
    await db
      .update(emailCampaigns)
      .set({ status: 'DONE', finishedAt: new Date() })
      .where(eq(emailCampaigns.id, campaignId));
  }
}
