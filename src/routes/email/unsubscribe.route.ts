import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { db } from '../../config/db';
import { leads } from '../../db/schema';
import { escapeHtml } from '../../lib/html';
import { suppress } from '../../services/suppression.service';
import type { AppEnv } from '../../types';

const r = new Hono<AppEnv>();

const TOKEN_RE = /^[a-f0-9]{32,64}$/;

/** j***@example.com: enough for people to know it is theirs */
const mask = (email: string) => email.replace(/^(.)[^@]*/, (_m, first: string) => `${first}***`);

const page = (title: string, body: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${escapeHtml(title)}</title>
<style>
body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f6f5fb;color:#1d1b2e}
main{max-width:440px;margin:12vh auto;padding:32px;background:#fff;border-radius:20px;box-shadow:0 8px 30px rgba(0,0,0,.06)}
h1{font-size:22px;margin:0 0 12px}p{line-height:1.6;color:#4a4760}
button{margin-top:12px;width:100%;padding:12px 16px;border:0;border-radius:12px;background:#4f46e5;color:#fff;font-size:15px;font-weight:600;cursor:pointer}
</style></head><body><main>${body}</main></body></html>`;

async function leadByToken(token: string) {
  if (!TOKEN_RE.test(token)) return null;
  const [lead] = await db
    .select({ id: leads.id, email: leads.email })
    .from(leads)
    .where(eq(leads.unsubscribeToken, token));
  return lead?.email ? { id: lead.id, email: lead.email } : null;
}

const notFoundPage = () =>
  page(
    'Link not valid',
    '<h1>This link is not valid</h1><p>It may be cut short. Open it again from the email.</p>',
  );

// GET only asks. Mail scanners open every link in an email, so a GET must not unsubscribe anyone.
r.get('/:token', async (c) => {
  const lead = await leadByToken(c.req.param('token'));
  if (!lead) return c.html(notFoundPage(), 404);
  return c.html(
    page(
      'Unsubscribe',
      `<h1>Stop these emails?</h1>
<p>We will stop sending offers and updates to <strong>${escapeHtml(mask(lead.email))}</strong>.</p>
<form method="post"><button type="submit">Unsubscribe</button></form>`,
    ),
  );
});

// POST: the button above, and the one-click unsubscribe of Gmail and others (RFC 8058)
r.post('/:token', async (c) => {
  const lead = await leadByToken(c.req.param('token'));
  if (!lead) return c.html(notFoundPage(), 404);
  await suppress(lead.email, 'UNSUBSCRIBED', lead.id);
  return c.html(
    page(
      'Unsubscribed',
      `<h1>You are unsubscribed</h1><p>${escapeHtml(mask(lead.email))} will not get offers or updates from us again.</p>`,
    ),
  );
});

export default r;

/** The link that goes in every promotional email */
export const unsubscribeUrl = (base: string, token: string) => `${base}/api/v1/email/unsubscribe/${token}`;
