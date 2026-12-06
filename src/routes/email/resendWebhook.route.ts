import { createHmac, timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { and, eq } from 'drizzle-orm';
import { db } from '../../config/db';
import { env } from '../../config/env';
import { emailCampaignRecipients as recipients } from '../../db/schema';
import { AppError } from '../../lib/errors';
import { suppress } from '../../services/suppression.service';
import type { AppEnv } from '../../types';

const r = new Hono<AppEnv>();

const TOLERANCE_S = 5 * 60; // an old (replayed) call is refused

/**
 * Resend signs webhooks the Svix way:
 * base64(HMAC-SHA256(secret, "<svix-id>.<svix-timestamp>.<raw body>")), sent as "v1,<sig>" (maybe several).
 */
export function verifySignature(
  secret: string,
  headers: { id?: string; timestamp?: string; signature?: string },
  body: string,
  nowMs = Date.now(),
) {
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowMs / 1000 - ts) > TOLERANCE_S) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const expected = Buffer.from(
    createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64'),
  );
  return signature.split(' ').some((part) => {
    const [version, sig] = part.split(',');
    if (version !== 'v1' || !sig) return false;
    const given = Buffer.from(sig);
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

type ResendEvent = {
  type: string;
  data?: { email_id?: string; bounce?: { type?: string; message?: string } };
};

// POST /api/v1/email/resend-webhook — Resend → Webhooks → endpoint, events: delivered, bounced, complained
r.post('/', bodyLimit({ maxSize: 256 * 1024 }), async (c) => {
  if (!env.RESEND_WEBHOOK_SECRET) {
    throw new AppError(503, 'WEBHOOK_OFF', 'RESEND_WEBHOOK_SECRET is not set');
  }
  const body = await c.req.text();
  const ok = verifySignature(
    env.RESEND_WEBHOOK_SECRET,
    {
      id: c.req.header('svix-id'),
      timestamp: c.req.header('svix-timestamp'),
      signature: c.req.header('svix-signature'),
    },
    body,
  );
  if (!ok) throw new AppError(401, 'BAD_SIGNATURE', 'Webhook signature does not match');

  let event: ResendEvent;
  try {
    event = JSON.parse(body) as ResendEvent;
  } catch {
    throw new AppError(400, 'BAD_JSON', 'Body is not JSON');
  }
  const emailId = event.data?.email_id;
  // the sales notification and other emails are not campaign rows: nothing to do
  const [row] = emailId
    ? await db
        .select({ id: recipients.id, email: recipients.email, leadId: recipients.leadId })
        .from(recipients)
        .where(eq(recipients.resendId, emailId))
    : [];
  if (!row) return c.json({ received: true });

  switch (event.type) {
    case 'email.delivered':
      // only moves SENT forward: a late "delivered" never hides a bounce
      await db
        .update(recipients)
        .set({ status: 'DELIVERED' })
        .where(and(eq(recipients.id, row.id), eq(recipients.status, 'SENT')));
      break;
    case 'email.bounced': {
      // a full mailbox (soft bounce) may work next time; a wrong address never will
      const soft = event.data?.bounce?.type?.toLowerCase() === 'transient';
      await db
        .update(recipients)
        .set(
          soft
            ? { status: 'FAILED', error: `Soft bounce: ${event.data?.bounce?.message ?? ''}`.slice(0, 1000) }
            : { status: 'BOUNCED', error: event.data?.bounce?.message?.slice(0, 1000) ?? null },
        )
        .where(eq(recipients.id, row.id));
      if (!soft) await suppress(row.email, 'BOUNCED', row.leadId);
      break;
    }
    case 'email.complained':
      await db.update(recipients).set({ status: 'COMPLAINED' }).where(eq(recipients.id, row.id));
      await suppress(row.email, 'COMPLAINED', row.leadId);
      break;
  }
  return c.json({ received: true });
});

export default r;
