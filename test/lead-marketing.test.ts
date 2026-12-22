import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq, like } from 'drizzle-orm';
import { app } from '../src/app';
import { db } from '../src/config/db';
import { emailSuppressions, leads, sites } from '../src/db/schema';
import { suppress } from '../src/services/suppression.service';
import { KEY_MAIN, adminReq, loginAs } from './helpers';

// every lead here uses this domain, so other test files never see them (and the list filters on it)
const DOMAIN = 'marketing.test';

const postLead = (body: unknown) =>
  app.request('/api/v1/public/leads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-site-key': KEY_MAIN },
    body: JSON.stringify(body),
  });

const unsub = (token: string, method = 'GET') =>
  app.request(`/api/v1/email/unsubscribe/${token}`, { method });

const base = {
  fullName: 'Mina Rahman',
  sourcePageUrl: 'https://exprovia.com/contact',
  message: 'We need a chatbot for our store.',
};

const leadRow = async (id: string) => (await db.select().from(leads).where(eq(leads.id, id)))[0]!;

let mainId: string;
async function rawLead(email: string, marketingConsent: boolean, fullName = email) {
  const [row] = await db
    .insert(leads)
    .values({ ...base, fullName, email, marketingConsent, sourceSiteId: mainId })
    .returning({ id: leads.id, token: leads.unsubscribeToken });
  return row!;
}

beforeAll(async () => {
  const [site] = await db.select({ id: sites.id }).from(sites).where(eq(sites.slug, 'exprovia-main'));
  mainId = site!.id;
});

afterAll(async () => {
  await db.delete(emailSuppressions).where(like(emailSuppressions.email, `%@${DOMAIN}`));
  await db.delete(leads).where(like(leads.email, `%@${DOMAIN}`));
});

describe('contact form fields', () => {
  it('keeps company, service, consent and where the visitor came from', async () => {
    const res = await postLead({
      ...base,
      email: `form1@${DOMAIN}`,
      company: 'Rahman Traders',
      serviceInterest: 'not-sure-yet',
      goal: 'Automate customer support intake.',
      budget: 'Not sure yet',
      marketingConsent: true,
      utmSource: 'google',
      utmMedium: 'cpc',
      utmCampaign: 'winter-offer',
      referrer: 'https://www.google.com/',
    });
    expect(res.status).toBe(201);
    const row = await leadRow((await res.json()).leadId);
    expect(row).toMatchObject({
      company: 'Rahman Traders',
      serviceInterest: 'Not sure yet',
      goal: 'Automate customer support intake.',
      budget: 'Not sure yet',
      marketingConsent: true,
      utmSource: 'google',
      utmMedium: 'cpc',
      utmCampaign: 'winter-offer',
      referrer: 'https://www.google.com/',
    });
    expect(row.consentAt).toBeInstanceOf(Date);
    expect(row.unsubscribeToken).toMatch(/^[a-f0-9]{32}$/);
  });

  it('no box ticked means no promotional email; empty boxes are saved as empty', async () => {
    const res = await postLead({ ...base, email: `form2@${DOMAIN}`, company: '', utmSource: '  ' });
    expect(res.status).toBe(201);
    const row = await leadRow((await res.json()).leadId);
    expect(row).toMatchObject({ marketingConsent: false, consentAt: null, company: null, utmSource: null });
  });

  it('rejects a consent that is not true/false and text that is too long', async () => {
    for (const bad of [
      { marketingConsent: 'yes' },
      { company: 'x'.repeat(256) },
      { referrer: 'x'.repeat(2001) },
    ]) {
      const res = await postLead({ ...base, email: `form3@${DOMAIN}`, ...bad });
      expect(res.status).toBe(400);
    }
  });
});

describe('unsubscribe link', () => {
  it('opening the link only asks; the button unsubscribes', async () => {
    const lead = await rawLead(`unsub1@${DOMAIN}`, true);

    const ask = await unsub(lead.token);
    expect(ask.status).toBe(200);
    const html = await ask.text();
    expect(html).toContain('u***@marketing.test'); // masked
    expect(html).toContain('<form method="post">');
    // a mail scanner opening the link must not unsubscribe anyone
    expect(
      await db
        .select()
        .from(emailSuppressions)
        .where(eq(emailSuppressions.email, `unsub1@${DOMAIN}`)),
    ).toEqual([]);

    const done = await unsub(lead.token, 'POST');
    expect(done.status).toBe(200);
    expect(await done.text()).toContain('You are unsubscribed');
    const [row] = await db
      .select()
      .from(emailSuppressions)
      .where(eq(emailSuppressions.email, `unsub1@${DOMAIN}`));
    expect(row).toMatchObject({ reason: 'UNSUBSCRIBED', leadId: lead.id });

    // pressing it again is fine
    expect((await unsub(lead.token, 'POST')).status).toBe(200);
  });

  it('a wrong or broken token shows "not valid" and changes nothing', async () => {
    for (const token of ['0'.repeat(32), 'abc', '<script>']) {
      expect((await unsub(encodeURIComponent(token))).status).toBe(404);
      expect((await unsub(encodeURIComponent(token), 'POST')).status).toBe(404);
    }
  });

  it('a bounce or complaint keeps the first reason', async () => {
    await suppress(`Twice@${DOMAIN.toUpperCase()}`, 'BOUNCED');
    await suppress(`twice@${DOMAIN}`, 'COMPLAINED');
    const [row] = await db
      .select()
      .from(emailSuppressions)
      .where(eq(emailSuppressions.email, `twice@${DOMAIN}`));
    expect(row!.reason).toBe('BOUNCED');
  });
});

describe('admin lead list', () => {
  let mgr: string;
  type Row = { fullName: string; marketingConsent: boolean; unsubscribed: boolean };

  const list = async (query = '') => {
    const res = await adminReq(mgr, 'GET', `/leads?q=list.${DOMAIN}&limit=50&${query}`);
    expect(res.status).toBe(200);
    return ((await res.json()) as { data: Row[] }).data;
  };
  const names = (rows: Row[]) => rows.map((r) => r.fullName).sort();

  beforeAll(async () => {
    mgr = await loginAs('leads@exprovia.test');
    await rawLead(`yes@list.${DOMAIN}`, true, 'Yes');
    await rawLead(`no@list.${DOMAIN}`, false, 'No');
    const gone = await rawLead(`gone@list.${DOMAIN}`, true, 'Gone');
    // the same person, from a second form: unsubscribing from one stops both
    await rawLead(`gone@list.${DOMAIN}`, true, 'Gone again');
    await unsub(gone.token, 'POST');
  });

  it('shows consent and unsubscribed on each row', async () => {
    const rows = await list();
    const by = Object.fromEntries(rows.map((r) => [r.fullName, r]));
    expect(by['Yes']).toMatchObject({ marketingConsent: true, unsubscribed: false });
    expect(by['No']).toMatchObject({ marketingConsent: false, unsubscribed: false });
    expect(by['Gone']).toMatchObject({ marketingConsent: true, unsubscribed: true });
    expect(by['Gone again']).toMatchObject({ unsubscribed: true });
  });

  it('canEmail=yes: ticked the box and not unsubscribed; canEmail=no: the rest', async () => {
    expect(names(await list('canEmail=yes'))).toEqual(['Yes']);
    expect(names(await list('canEmail=no'))).toEqual(['Gone', 'Gone again', 'No']);
    expect((await adminReq(mgr, 'GET', '/leads?canEmail=maybe')).status).toBe(400);
  });

  it('the lead detail never shows the unsubscribe token', async () => {
    const [row] = await db
      .select({ id: leads.id })
      .from(leads)
      .where(eq(leads.email, `yes@list.${DOMAIN}`));
    const res = await adminReq(mgr, 'GET', `/leads/${row!.id}`);
    const { data } = await res.json();
    expect(data.unsubscribeToken).toBeUndefined();
    expect(data).toMatchObject({ marketingConsent: true, unsubscribed: false });
    const patched = await adminReq(mgr, 'PATCH', `/leads/${row!.id}`, { status: 'PROCESSED' });
    expect((await patched.json()).data.unsubscribeToken).toBeUndefined();
  });

  it('the CSV has the new columns', async () => {
    const res = await adminReq(mgr, 'GET', `/leads/export.csv?q=list.${DOMAIN}`);
    const [header, ...lines] = (await res.text()).trim().split(/\r?\n/);
    expect(header).toContain(
      '"company","serviceInterest","goal","budget","projectType","marketingConsent","unsubscribed"',
    );
    expect(header).toContain('"utmSource","utmMedium","utmCampaign"');
    expect(lines.some((l) => l.includes('Gone') && l.includes('"yes","yes"'))).toBe(true);
  });
});
