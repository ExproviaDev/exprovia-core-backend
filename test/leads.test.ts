import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { eq, like } from 'drizzle-orm';
import { app } from '../src/app';
import { db } from '../src/config/db';
import { env } from '../src/config/env';
import { leads, sites, type Lead } from '../src/db/schema';
import { LeadDispatcher, leadEmail } from '../src/services/leadDispatcher.service';
import { KEY_MAIN, KEY_P1 } from './helpers';

const KEY_P2 = 'exp_dev_portfolio-2';

const post = (body: unknown, key = KEY_P1) =>
  app.request('/api/v1/public/leads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-site-key': key },
    body: JSON.stringify(body),
  });

const valid = {
  fullName: 'Jane Doe',
  email: 'Jane@Example.test',
  phone: '+1234567890',
  sourcePageUrl: 'https://exprovia.com/services/cloud-architecture',
  message: 'Looking for migration support.',
};

const leadById = async (id: string) => (await db.select().from(leads).where(eq(leads.id, id)))[0]!;

async function waitFor(check: () => Promise<boolean>, ms = 3000) {
  const end = Date.now() + ms;
  while (!(await check()) && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
}

/** A lead straight in the DB, as if the server stopped before the background work ran */
async function rawLead(email: string) {
  const [site] = await db.select({ id: sites.id }).from(sites).where(eq(sites.slug, 'portfolio-1'));
  const [row] = await db
    .insert(leads)
    .values({ ...valid, email, sourceSiteId: site!.id })
    .returning({ id: leads.id });
  return row!.id;
}

afterAll(async () => {
  await db.delete(leads).where(like(leads.email, '%@example.test'));
});

describe('POST /public/leads', () => {
  it('creates a lead (contract 7.E) and answers before the email / CRM work', async () => {
    const res = await post(valid);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toEqual({
      success: true,
      message: 'Lead submitted successfully',
      leadId: expect.any(String),
    });
    const row = await leadById(body.leadId);
    expect(row).toMatchObject({ email: 'jane@example.test', status: 'NEW', phone: '+1234567890' });

    // then, in the background: email logged (no Resend key in tests), CRM skipped (no URL)
    await waitFor(async () => (await leadById(body.leadId)).thirdPartySyncStatus !== 'PENDING');
    const done = await leadById(body.leadId);
    expect(done.notifiedAt).not.toBeNull();
    expect(done.thirdPartySyncStatus).toBe('SKIPPED');
  });

  it('an empty phone is fine; extra fields are kept', async () => {
    const res = await post({ ...valid, phone: '', extraFields: { budget: '10k-25k', seats: 12 } });
    expect(res.status).toBe(201);
    const row = await leadById((await res.json()).leadId);
    expect(row.phone).toBeNull();
    expect(row.extraFields).toEqual({ budget: '10k-25k', seats: 12 });
  });

  it('validates input', async () => {
    for (const bad of [
      { ...valid, email: 'not-an-email' },
      { ...valid, message: 'hi' },
      { ...valid, phone: 'call me maybe' },
    ])
      expect((await post(bad, KEY_MAIN)).status).toBe(400);
  });

  it('honeypot answers 201 but saves nothing', async () => {
    const before = (await db.select({ id: leads.id }).from(leads)).length;
    const res = await post({ ...valid, website: 'http://spam.example' });
    expect(res.status).toBe(201);
    const { leadId } = await res.json();
    expect((await db.select({ id: leads.id }).from(leads)).length).toBe(before);
    expect(await db.select().from(leads).where(eq(leads.id, leadId))).toHaveLength(0);
  });

  it('needs a site key', async () => {
    const res = await app.request('/api/v1/public/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(valid),
    });
    expect(res.status).toBe(401);
  });

  it('rate limits the 6th submit in 10 minutes from one site + IP', async () => {
    // a site no other test posts to, so the count starts at 0
    for (let i = 0; i < 5; i++) expect((await post(valid, KEY_P2)).status).toBe(201);
    const sixth = await post(valid, KEY_P2);
    expect(sixth.status).toBe(429);
    expect(Number(sixth.headers.get('retry-after'))).toBeGreaterThan(0);
  });
});

describe('sales email', () => {
  it('escapes everything from the lead, field names too, and keeps the subject on one line', () => {
    const lead = {
      fullName: 'Eve\r\nBcc: x@evil.example',
      email: 'eve@example.test',
      phone: null,
      message: '<script>alert(1)</script>\nline 2',
      sourcePageUrl: 'https://exprovia.com/?a=1&b=2',
      extraFields: { '<img src=x onerror=alert(1)>': '<b>bold</b>' },
    } as unknown as Lead;
    const { subject, html } = leadEmail(lead, 'Exprovia Global');
    expect(subject).toBe('[New Lead - Exprovia Global] Eve Bcc: x@evil.example');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<b>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;<br>line 2');
    expect(html).toContain('a=1&amp;b=2');
    expect(html).toContain('Phone:</strong> N/A');
  });

  it('in production without a Resend key, the lead is not marked as emailed', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    env.isProd = true;
    try {
      const res = await post({ ...valid, email: 'no-resend@example.test' });
      const { leadId } = await res.json();
      await waitFor(async () => (await leadById(leadId)).thirdPartySyncStatus !== 'PENDING');
      expect((await leadById(leadId)).notifiedAt).toBeNull(); // recoverPending sends it once the key is set
      expect(error.mock.calls.some(([m]) => String(m).includes('RESEND_API_KEY is not set'))).toBe(true);
    } finally {
      env.isProd = false;
      error.mockRestore();
    }
  });
});

describe('CRM webhook', () => {
  const calls: unknown[] = [];
  let status = 200;
  const crm: Server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      calls.push(JSON.parse(body));
      res.writeHead(status).end('{"received":true}');
    });
  });
  const saved = env.CRM_WEBHOOK_URL;

  beforeAll(() => new Promise<void>((ok) => crm.listen(0, '127.0.0.1', ok)));
  afterEach(() => {
    env.CRM_WEBHOOK_URL = saved;
    status = 200;
  });
  afterAll(() => new Promise<void>((ok) => crm.close(() => ok())));
  const crmUrl = () => `http://127.0.0.1:${(crm.address() as AddressInfo).port}/hook`;

  it('sends the lead and marks it SYNCED', async () => {
    env.CRM_WEBHOOK_URL = crmUrl();
    const id = await rawLead('crm-ok@example.test');
    await LeadDispatcher.process(id);
    const row = await leadById(id);
    expect(row.thirdPartySyncStatus).toBe('SYNCED');
    expect(row.thirdPartyLogs).toMatchObject({ status: 200, body: '{"received":true}' });
    expect(calls.at(-1)).toMatchObject({
      event: 'lead.created',
      siteName: 'Portfolio One',
      lead: { id, email: 'crm-ok@example.test' },
    });
  });

  it('an error answer → FAILED with the status in the log', async () => {
    env.CRM_WEBHOOK_URL = crmUrl();
    status = 500;
    const id = await rawLead('crm-500@example.test');
    await LeadDispatcher.process(id);
    expect(await leadById(id)).toMatchObject({
      thirdPartySyncStatus: 'FAILED',
      thirdPartyLogs: { status: 500 },
    });
  });

  it('an unreachable URL → FAILED with the error in the log', async () => {
    env.CRM_WEBHOOK_URL = 'http://127.0.0.1:1/hook';
    const id = await rawLead('crm-down@example.test');
    await LeadDispatcher.process(id);
    const row = await leadById(id);
    expect(row.thirdPartySyncStatus).toBe('FAILED');
    expect(row.thirdPartyLogs).toHaveProperty('error');
  });
});

describe('restart recovery', () => {
  it('finishes a half-done lead once; running again or twice at once sends no second email', async () => {
    const mail = vi.spyOn(console, 'info').mockImplementation(() => {});
    const sentFor = (name: string) =>
      mail.mock.calls.filter(([m]) => String(m).startsWith('[dev-mail]') && String(m).includes(name)).length;
    try {
      const id = await rawLead('recover@example.test');
      await db.update(leads).set({ fullName: 'Recover Me' }).where(eq(leads.id, id));

      await Promise.all([LeadDispatcher.recoverPending(), LeadDispatcher.process(id)]);
      const row = await leadById(id);
      expect(row.notifiedAt).not.toBeNull();
      expect(row.thirdPartySyncStatus).toBe('SKIPPED');
      expect(sentFor('Recover Me')).toBe(1);

      await LeadDispatcher.recoverPending(); // nothing left to do
      expect(sentFor('Recover Me')).toBe(1);
    } finally {
      mail.mockRestore();
    }
  });
});
