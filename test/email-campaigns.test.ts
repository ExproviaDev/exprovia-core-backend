import { createHmac } from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { eq, inArray, like } from 'drizzle-orm';
import { app } from '../src/app';
import { db } from '../src/config/db';
import { env } from '../src/config/env';
import {
  emailCampaignRecipients as recipients,
  emailCampaigns,
  emailSuppressions,
  emailTemplates,
  leads,
  sites,
} from '../src/db/schema';
import {
  CampaignSender,
  marketingMail,
  type BatchResult,
  type OutgoingEmail,
} from '../src/services/campaignSender.service';
import { suppress } from '../src/services/suppression.service';
import { verifySignature } from '../src/routes/email/resendWebhook.route';
import { adminReq, loginAs } from './helpers';

// every lead, template and campaign here is marked, so the cleanup finds only ours
const DOMAIN = 'campaign.test';
const T = 'T-'; // template and campaign names

const template = {
  name: `${T}Winter offer`,
  subject: 'A winter offer for {{company}}',
  preheader: 'Only this month',
  heading: 'Hi {{firstName}},',
  body: 'We have a new chatbot plan.\n\nIt answers from your own content, day and night.',
  ctaLabel: 'Book a call',
  ctaHref: 'https://exprovia.com/#contact',
  footerAddress: 'Exprovia, 1 Example Street, Dhaka',
};

let mgr: string;
let mainId: string;

// ── the fake Resend ──
let calls: { emails: OutgoingEmail[]; key: string }[] = [];
let answer: (emails: OutgoingEmail[], call: number) => BatchResult;
const okAnswer = (emails: OutgoingEmail[]): BatchResult => ({
  ok: true,
  ids: emails.map(() => `re_${crypto.randomUUID()}`),
});

beforeAll(async () => {
  mgr = await loginAs('leads@exprovia.test');
  const [site] = await db.select({ id: sites.id }).from(sites).where(eq(sites.slug, 'exprovia-main'));
  mainId = site!.id;
});

beforeEach(() => {
  vi.restoreAllMocks();
  calls = [];
  answer = okAnswer;
  vi.spyOn(marketingMail, 'enabled').mockReturnValue(true);
  vi.spyOn(marketingMail, 'sendBatch').mockImplementation(async (emails, key) => {
    calls.push({ emails, key });
    return answer(emails, calls.length);
  });
});

afterAll(async () => {
  vi.restoreAllMocks();
  await db.delete(emailCampaigns).where(like(emailCampaigns.name, `${T}%`));
  await db.delete(emailTemplates).where(like(emailTemplates.name, `${T}%`));
  await db.delete(emailSuppressions).where(like(emailSuppressions.email, `%@${DOMAIN}`));
  await db.delete(leads).where(like(leads.email, `%@${DOMAIN}`));
});

async function lead(local: string, opts: { consent?: boolean; name?: string; company?: string | null } = {}) {
  const [row] = await db
    .insert(leads)
    .values({
      sourceSiteId: mainId,
      sourcePageUrl: 'https://exprovia.com/contact',
      fullName: opts.name ?? 'Mina Rahman',
      email: `${local}@${DOMAIN}`,
      message: 'Tell me more please.',
      company: opts.company === undefined ? 'Rahman Traders' : opts.company,
      marketingConsent: opts.consent ?? true,
    })
    .returning({ id: leads.id, token: leads.unsubscribeToken });
  return row!;
}

const req = (method: string, path: string, body?: unknown) => adminReq(mgr, method, `/email${path}`, body);

async function newTemplate(over: Partial<typeof template> = {}) {
  const res = await req('POST', '/templates', { ...template, ...over });
  expect(res.status).toBe(201);
  return (await res.json()).data as { id: string };
}

/** Makes a campaign and waits until it has finished sending */
async function send(templateId: string, audience: object, name?: string) {
  const res = await req('POST', '/campaigns', { templateId, name: name ?? `${T}campaign`, ...audience });
  const body = await res.json();
  if (res.status === 201) await CampaignSender.start(body.data.id);
  return { status: res.status, body };
}

const rowsOf = (campaignId: string) =>
  db.select().from(recipients).where(eq(recipients.campaignId, campaignId)).orderBy(recipients.email);

describe('templates', () => {
  it('status says sending is off until the key and sender are set', async () => {
    vi.restoreAllMocks();
    const res = await req('GET', '/status');
    expect((await res.json()).data).toEqual({ sending: false, webhook: false, from: null });
  });

  it('create, read, change and delete', async () => {
    const { id } = await newTemplate();
    const got = await (await req('GET', `/templates/${id}`)).json();
    expect(got.data).toMatchObject({ subject: template.subject, ctaHref: template.ctaHref });

    const put = await req('PUT', `/templates/${id}`, { ...template, ctaLabel: '', ctaHref: '' });
    expect(put.status).toBe(200);
    expect((await put.json()).data).toMatchObject({ ctaLabel: null, ctaHref: null });

    const list = await (await req('GET', '/templates')).json();
    expect(list.data.some((t: { id: string }) => t.id === id)).toBe(true);

    expect((await req('DELETE', `/templates/${id}`)).status).toBe(200);
    expect((await req('GET', `/templates/${id}`)).status).toBe(404);
  });

  it('refuses unknown {{words}}, a half button and links that are not https', async () => {
    const cases: [Partial<typeof template>, string][] = [
      { body: 'Hi {{fristName}}' } as never,
      { ctaHref: '' } as never,
      { ctaLabel: '' } as never,
      { ctaHref: 'http://exprovia.com' } as never,
      { ctaHref: 'javascript:alert(1)' } as never,
      { footerAddress: '' } as never,
    ].map((c, i) => [c, ['body', 'ctaHref', 'ctaLabel', 'ctaHref', 'ctaHref', 'footerAddress'][i]!]);
    for (const [over, path] of cases) {
      const res = await req('POST', '/templates', { ...template, ...over });
      expect(res.status).toBe(400);
      const details = (await res.json()).error.details as { path: string }[];
      expect(details.map((d) => d.path)).toContain(path);
    }
  });

  it('preview fills the words for a sample person and escapes what was typed', async () => {
    const res = await req('POST', '/templates/preview', {
      ...template,
      body: 'Line one <script>alert(1)</script>\nline two\n\nNew paragraph',
    });
    const { data } = await res.json();
    expect(data.subject).toBe('A winter offer for Acme Ltd');
    expect(data.html).toContain('Hi Alex,');
    expect(data.html).toContain('&lt;script&gt;');
    expect(data.html).not.toContain('<script>');
    expect(data.html).toContain('Line one &lt;script&gt;alert(1)&lt;/script&gt;<br>line two');
    expect(data.html).toContain('Unsubscribe');
    expect(data.text).toContain('Book a call: https://exprovia.com/#contact');
  });

  it('a test email goes to the given address with [Test] in front', async () => {
    const { id } = await newTemplate();
    const res = await req('POST', `/templates/${id}/test`, { to: 'Me@Example.test' });
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.emails[0]).toMatchObject({
      to: 'me@example.test',
      subject: '[Test] A winter offer for Acme Ltd',
    });
  });

  it('only lead managers (and super admins)', async () => {
    const writer = await loginAs('writer@exprovia.test');
    expect((await adminReq(writer, 'GET', '/email/templates')).status).toBe(403);
  });
});

describe('campaigns', () => {
  it('is refused while sending is off, and nothing is saved', async () => {
    const { id } = await newTemplate();
    const l = await lead('off');
    vi.spyOn(marketingMail, 'enabled').mockReturnValue(false);
    const res = await req('POST', '/campaigns', { templateId: id, name: `${T}off`, leadIds: [l.id] });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('EMAIL_SENDING_OFF');
    expect(
      await db
        .select()
        .from(emailCampaigns)
        .where(eq(emailCampaigns.name, `${T}off`)),
    ).toEqual([]);
  });

  it('count: only leads that ticked the box and did not unsubscribe, one per address', async () => {
    const a = await lead('count-a');
    const a2 = await lead('count-a'); // same person, second form
    const b = await lead('count-b', { consent: false });
    const c = await lead('count-c');
    await suppress(`count-c@${DOMAIN}`, 'UNSUBSCRIBED');
    const res = await req('POST', '/campaigns/count', { leadIds: [a.id, a2.id, b.id, c.id] });
    expect((await res.json()).data).toEqual({ picked: 4, canEmail: 1 });

    const none = await req('POST', '/campaigns', {
      templateId: (await newTemplate()).id,
      leadIds: [b.id, c.id],
    });
    expect(none.status).toBe(422);
    expect((await none.json()).error.code).toBe('NO_RECIPIENTS');
  });

  it('either the ticked rows or a filter, not both', async () => {
    const { id } = await newTemplate();
    const l = await lead('both');
    for (const body of [{}, { leadIds: [l.id], filter: { q: DOMAIN } }]) {
      expect((await req('POST', '/campaigns', { templateId: id, ...body })).status).toBe(400);
    }
  });

  it('sends one personal email per person, with their own unsubscribe link', async () => {
    const { id } = await newTemplate();
    const mina = await lead('mina', { name: 'Mina Rahman', company: 'Rahman Traders' });
    const tom = await lead('tom', { name: 'Tom', company: null });
    const { status, body } = await send(id, { leadIds: [mina.id, tom.id] });
    expect(status).toBe(201);
    expect(body.data.recipients).toBe(2);

    expect(calls).toHaveLength(1);
    const byTo = Object.fromEntries(calls[0]!.emails.map((e) => [e.to, e]));
    const toMina = byTo[`mina@${DOMAIN}`]!;
    expect(toMina.subject).toBe('A winter offer for Rahman Traders');
    expect(toMina.html).toContain('Hi Mina,');
    expect(toMina.headers!['List-Unsubscribe']).toBe(
      `<${env.publicApiUrl}/api/v1/email/unsubscribe/${mina.token}>`,
    );
    expect(toMina.headers!['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    expect(toMina.text).toContain(mina.token);
    expect(byTo[`tom@${DOMAIN}`]!.subject).toBe('A winter offer for'); // no company: left empty

    const rows = await rowsOf(body.data.id);
    expect(rows.map((r) => r.status)).toEqual(['SENT', 'SENT']);
    expect(rows.every((r) => r.resendId?.startsWith('re_') && r.attempts === 1)).toBe(true);
    const detail = await (await req('GET', `/campaigns/${body.data.id}`)).json();
    expect(detail.data).toMatchObject({ status: 'DONE', running: false, counts: { total: 2, SENT: 2 } });
  });

  it('a filter sends to everyone in the list, 100 per call to Resend', async () => {
    const { id } = await newTemplate();
    await db.insert(leads).values(
      Array.from({ length: 205 }, (_, i) => ({
        sourceSiteId: mainId,
        sourcePageUrl: 'https://exprovia.com/contact',
        fullName: `Bulk ${i}`,
        email: `bulk${i}@many.${DOMAIN}`,
        message: 'Bulk lead here.',
        marketingConsent: true,
      })),
    );
    // the leads page sends all its filters, sync and canEmail included
    const { status, body } = await send(id, {
      filter: { q: `many.${DOMAIN}`, syncStatus: 'PENDING', canEmail: 'yes' },
    });
    expect(status).toBe(201);
    expect(calls.map((c) => c.emails.length)).toEqual([100, 100, 5]);
    expect(new Set(calls.map((c) => c.key)).size).toBe(3);
    const list = await (await req('GET', `/campaigns/${body.data.id}/recipients?status=SENT&limit=5`)).json();
    expect(list.meta.total).toBe(205);
  });

  it('someone who unsubscribes after the campaign was made is skipped', async () => {
    const { id } = await newTemplate();
    const keep = await lead('late-keep');
    const gone = await lead('late-gone');
    answer = () => ({ ok: false, message: 'boom' }); // first run: nobody gets it
    const { body } = await send(id, { leadIds: [keep.id, gone.id] });
    await suppress(`late-gone@${DOMAIN}`, 'UNSUBSCRIBED');
    answer = okAnswer;
    expect((await req('POST', `/campaigns/${body.data.id}/retry`)).status).toBe(202);
    await CampaignSender.start(body.data.id);
    const rows = await rowsOf(body.data.id);
    expect(rows.map((r) => [r.email.split('@')[0], r.status])).toEqual([
      ['late-gone', 'SKIPPED'],
      ['late-keep', 'SENT'],
    ]);
    expect(calls.at(-1)!.emails.map((e) => e.to)).toEqual([`late-keep@${DOMAIN}`]);
  });

  it('a failed send shows the reason; retry sends again with a new key', async () => {
    const { id } = await newTemplate();
    const l = await lead('fail');
    answer = () => ({ ok: false, message: 'The domain is not verified' });
    const { body } = await send(id, { leadIds: [l.id] });
    const [row] = await rowsOf(body.data.id);
    expect(row).toMatchObject({ status: 'FAILED', error: 'The domain is not verified', attempts: 1 });
    expect((await (await req('GET', `/campaigns/${body.data.id}`)).json()).data.status).toBe('DONE');

    answer = okAnswer;
    expect((await req('POST', `/campaigns/${body.data.id}/retry`)).status).toBe(202);
    await CampaignSender.start(body.data.id);
    expect((await rowsOf(body.data.id))[0]).toMatchObject({ status: 'SENT', error: null, attempts: 2 });
    expect(calls[1]!.key).not.toBe(calls[0]!.key);

    const again = await req('POST', `/campaigns/${body.data.id}/retry`);
    expect(again.status).toBe(409);
    expect((await again.json()).error.code).toBe('NOTHING_TO_RETRY');
  });

  it('after a restart, a campaign left in SENDING is resumed and only QUEUED people get it', async () => {
    const { id } = await newTemplate();
    const a = await lead('stuck-a');
    const b = await lead('stuck-b');
    const { body } = await send(id, { leadIds: [a.id, b.id] });
    const [ra] = await rowsOf(body.data.id);
    // what a deploy mid-send leaves behind: the campaign SENDING, one person still QUEUED
    await db
      .update(emailCampaigns)
      .set({ status: 'SENDING', finishedAt: null })
      .where(eq(emailCampaigns.id, body.data.id));
    await db.update(recipients).set({ status: 'QUEUED' }).where(eq(recipients.id, ra!.id));
    calls = [];

    expect(await CampaignSender.resumeStuck()).toBeGreaterThanOrEqual(1);
    expect(calls.flatMap((c) => c.emails.map((e) => e.to))).toEqual([ra!.email]);
    expect((await (await req('GET', `/campaigns/${body.data.id}`)).json()).data.status).toBe('DONE');
    expect((await rowsOf(body.data.id)).every((r) => r.status === 'SENT')).toBe(true);
  });

  it('a rate limit is waited out once, with the same key so nothing goes twice', async () => {
    const { id } = await newTemplate();
    const l = await lead('rate');
    answer = (emails, call) =>
      call === 1 ? { ok: false, message: 'Too many requests', retryAfterMs: 1 } : okAnswer(emails);
    const { body } = await send(id, { leadIds: [l.id] });
    expect(calls).toHaveLength(2);
    expect(calls[0]!.key).toBe(calls[1]!.key);
    expect((await rowsOf(body.data.id))[0]!.status).toBe('SENT');
  });

  it('resend one person; never to an address that unsubscribed or bounced', async () => {
    const { id } = await newTemplate();
    const a = await lead('one-a');
    const b = await lead('one-b');
    const { body } = await send(id, { leadIds: [a.id, b.id] });
    const [ra, rb] = await rowsOf(body.data.id);

    const res = await req('POST', `/campaigns/${body.data.id}/recipients/${ra!.id}/resend`);
    expect(res.status).toBe(202);
    await CampaignSender.start(body.data.id);
    expect(calls.at(-1)!.emails.map((e) => e.to)).toEqual([`one-a@${DOMAIN}`]);
    expect((await rowsOf(body.data.id))[0]).toMatchObject({ status: 'SENT', attempts: 2 });

    await suppress(`one-b@${DOMAIN}`, 'UNSUBSCRIBED');
    const blocked = await req('POST', `/campaigns/${body.data.id}/recipients/${rb!.id}/resend`);
    expect(blocked.status).toBe(409);
    expect((await blocked.json()).error.code).toBe('SUPPRESSED');

    // a recipient of another campaign is not found here
    const other = await send(id, { leadIds: [a.id] });
    expect((await req('POST', `/campaigns/${other.body.data.id}/recipients/${rb!.id}/resend`)).status).toBe(
      404,
    );
  });

  it('editing the template later does not change a campaign that was sent', async () => {
    const { id } = await newTemplate();
    const l = await lead('copy');
    const { body } = await send(id, { leadIds: [l.id] });
    await req('PUT', `/templates/${id}`, { ...template, subject: 'Something else' });
    const detail = await (await req('GET', `/campaigns/${body.data.id}`)).json();
    expect(detail.data.subject).toBe(template.subject);
    const list = await (await req('GET', '/campaigns?limit=100')).json();
    expect(list.data.find((c: { id: string }) => c.id === body.data.id).counts).toMatchObject({ SENT: 1 });
  });
});

describe('Resend webhook', () => {
  const secret = `whsec_${Buffer.from('a-test-signing-secret-of-32-bytes!').toString('base64')}`;

  function sign(body: string, ts = Math.floor(Date.now() / 1000)) {
    const id = `msg_${crypto.randomUUID()}`;
    const key = Buffer.from(secret.slice(6), 'base64');
    const sig = createHmac('sha256', key).update(`${id}.${ts}.${body}`).digest('base64');
    return { 'svix-id': id, 'svix-timestamp': String(ts), 'svix-signature': `v1,${sig}` };
  }
  const hook = (event: object, headers?: Record<string, string>) => {
    const body = JSON.stringify(event);
    return app.request('/api/v1/email/resend-webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(headers ?? sign(body)) },
      body,
    });
  };

  /** A sent campaign row, so the webhook has something to find */
  async function sentRow(local: string) {
    const { id } = await newTemplate();
    const l = await lead(local);
    const { body } = await send(id, { leadIds: [l.id] });
    return (await rowsOf(body.data.id))[0]!;
  }
  const statusOf = async (rowId: string) =>
    (await db.select().from(recipients).where(eq(recipients.id, rowId)))[0]!.status;
  const suppressed = async (local: string) =>
    (
      await db
        .select()
        .from(emailSuppressions)
        .where(eq(emailSuppressions.email, `${local}@${DOMAIN}`))
    )[0];

  beforeAll(() => {
    env.RESEND_WEBHOOK_SECRET = secret;
  });
  afterAll(() => {
    delete env.RESEND_WEBHOOK_SECRET;
  });

  it('is off without the secret', async () => {
    delete env.RESEND_WEBHOOK_SECRET;
    expect((await hook({ type: 'email.delivered' })).status).toBe(503);
    env.RESEND_WEBHOOK_SECRET = secret;
  });

  it('refuses a wrong, missing or old signature', async () => {
    const body = JSON.stringify({ type: 'email.delivered' });
    expect(
      (await hook({ type: 'email.delivered' }, { ...sign(body), 'svix-signature': 'v1,AAAA' })).status,
    ).toBe(401);
    expect((await hook({ type: 'email.delivered' }, {})).status).toBe(401);
    const old = Math.floor(Date.now() / 1000) - 10 * 60;
    expect((await hook({ type: 'email.delivered' }, sign(body, old))).status).toBe(401);
  });

  it('accepts any of several signatures (secret rotation)', () => {
    const body = '{}';
    const h = sign(body);
    expect(
      verifySignature(
        secret,
        { id: h['svix-id'], timestamp: h['svix-timestamp'], signature: `v1,bad ${h['svix-signature']}` },
        body,
      ),
    ).toBe(true);
  });

  it('delivered moves SENT forward, but never hides a bounce', async () => {
    const row = await sentRow('hook-ok');
    expect((await hook({ type: 'email.delivered', data: { email_id: row.resendId } })).status).toBe(200);
    expect(await statusOf(row.id)).toBe('DELIVERED');

    const other = await sentRow('hook-late');
    await hook({ type: 'email.bounced', data: { email_id: other.resendId, bounce: { type: 'Permanent' } } });
    await hook({ type: 'email.delivered', data: { email_id: other.resendId } });
    expect(await statusOf(other.id)).toBe('BOUNCED');
  });

  it('a hard bounce or a spam complaint stops all future email to that address', async () => {
    const hard = await sentRow('hook-hard');
    await hook({
      type: 'email.bounced',
      data: { email_id: hard.resendId, bounce: { type: 'Permanent', message: 'No such user' } },
    });
    expect(await statusOf(hard.id)).toBe('BOUNCED');
    expect(await suppressed('hook-hard')).toMatchObject({ reason: 'BOUNCED' });

    const spam = await sentRow('hook-spam');
    await hook({ type: 'email.complained', data: { email_id: spam.resendId } });
    expect(await statusOf(spam.id)).toBe('COMPLAINED');
    expect(await suppressed('hook-spam')).toMatchObject({ reason: 'COMPLAINED' });

    // they no longer show up as people who can get email
    const res = await adminReq(mgr, 'GET', `/leads?q=hook-&canEmail=yes&limit=50`);
    const emails = ((await res.json()).data as { email: string }[]).map((l) => l.email);
    expect(emails).not.toContain(`hook-hard@${DOMAIN}`);
    expect(emails).not.toContain(`hook-spam@${DOMAIN}`);
  });

  it('a soft bounce (full mailbox) is a failure that can be retried, not a block', async () => {
    const row = await sentRow('hook-soft');
    await hook({
      type: 'email.bounced',
      data: { email_id: row.resendId, bounce: { type: 'Transient', message: 'Mailbox full' } },
    });
    expect(await statusOf(row.id)).toBe('FAILED');
    expect(await suppressed('hook-soft')).toBeUndefined();
  });

  it('an email that is not from a campaign is fine', async () => {
    expect((await hook({ type: 'email.delivered', data: { email_id: 're_unknown' } })).status).toBe(200);
    const ids = await db
      .select({ id: recipients.id })
      .from(recipients)
      .where(inArray(recipients.resendId, ['re_unknown']));
    expect(ids).toEqual([]);
  });
});
