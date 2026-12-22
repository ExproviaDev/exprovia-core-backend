import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import { app } from '../src/app';
import { db } from '../src/config/db';
import { leadFormSettings, leads, sites, type Lead } from '../src/db/schema';
import { leadEmail } from '../src/services/leadDispatcher.service';
import { adminReq, loginAs, publicGet } from './helpers';

// Per website: the project types its lead form offers, and whether an email is required.
// portfolio-4: no other test posts leads to it, so its rate limit starts at 0.
const SLUG = 'portfolio-4';
const KEY = `exp_dev_${SLUG}`;
const OTHER_KEY = 'exp_dev_portfolio-5';

let mgr: string;
let siteId: string;
let ip = 0;
const made: string[] = [];

const post = (body: object, key = KEY) =>
  app.request('/api/v1/public/leads', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-site-key': key,
      'x-forwarded-for': `203.0.113.${++ip}`,
    },
    body: JSON.stringify({
      fullName: 'Portfolio Visitor',
      sourcePageUrl: 'https://portfolio.example.test/',
      message: 'I need a new store.',
      ...body,
    }),
  });
const saved = async (body: object) => {
  const res = await post(body);
  expect(res.status, await res.clone().text()).toBe(201);
  const { leadId } = await res.json();
  made.push(leadId);
  return (await db.select().from(leads).where(eq(leads.id, leadId)))[0]!;
};
const put = (body: object) =>
  adminReq(mgr, 'PUT', `/leads/form-options/${siteId}`, {
    serviceCategoryIds: [],
    budgetOptions: [],
    ...body,
  });
const options = async (key = KEY) => (await (await publicGet('/leads/form-options', key)).json()).data;
const paths = async (res: Response) =>
  ((await res.json()).error.details as { path: string }[]).map((d) => d.path);

beforeAll(async () => {
  mgr = await loginAs('leads@exprovia.test');
  const [site] = await db.select({ id: sites.id }).from(sites).where(eq(sites.slug, SLUG));
  siteId = site!.id;
  await db.delete(leadFormSettings).where(eq(leadFormSettings.siteId, siteId));
});
afterEach(async () => {
  await db.delete(leadFormSettings).where(eq(leadFormSettings.siteId, siteId));
});
afterAll(async () => {
  if (made.length) await db.delete(leads).where(inArray(leads.id, made));
});

describe('lead form settings per website', () => {
  it('a website with no settings: no project types, email required', async () => {
    const { data } = await (await adminReq(mgr, 'GET', `/leads/form-options/${siteId}`)).json();
    expect(data).toMatchObject({ projectTypes: [], emailRequired: true });
    for (const body of [{}, { email: '' }]) {
      const res = await post(body);
      expect(res.status).toBe(400);
      expect(await paths(res)).toContain('email');
    }
  });

  it('project types are kept in order, for this website only', async () => {
    const projectTypes = ['WordPress', 'Shopify', 'Wix / Squarespace', 'Other'];
    expect((await put({ projectTypes, emailRequired: false })).status).toBe(200);
    expect(await options()).toMatchObject({ projectTypes, emailRequired: false });
    expect(await options(OTHER_KEY)).toMatchObject({ projectTypes: [], emailRequired: true });
    // a client that does not know the new fields leaves them as they are
    expect((await put({ budgetOptions: ['Under $1k'] })).status).toBe(200);
    expect(await options()).toMatchObject({
      projectTypes,
      emailRequired: false,
      budgetOptions: ['Under $1k', 'Not sure yet'],
    });
    for (const bad of [['Shopify', 'shopify'], [''], Array.from({ length: 21 }, (_, i) => `T${i}`)])
      expect((await put({ projectTypes: bad })).status).toBe(400);
  });

  it('the lead keeps its project type; one that is not offered is a 400 on the field', async () => {
    await put({ projectTypes: ['Shopify'] });
    expect(await saved({ email: 'v@portfolio.test', projectType: 'Shopify' })).toMatchObject({
      projectType: 'Shopify',
    });
    expect((await saved({ email: 'v@portfolio.test' })).projectType).toBeNull();
    const res = await post({ email: 'v@portfolio.test', projectType: 'Webflow' });
    expect(res.status).toBe(400);
    expect(await paths(res)).toContain('projectType');
  });

  it('email not required: saved without one, never in a promotional send, a wrong one still fails', async () => {
    await put({ emailRequired: false });
    const lead = await saved({ email: '', marketingConsent: true });
    expect(lead).toMatchObject({ email: null, marketingConsent: false, consentAt: null });
    expect((await saved({})).email).toBeNull();
    expect((await post({ email: 'not-an-email' })).status).toBe(400);

    // even if a row says yes, there is no address to send to
    await db.update(leads).set({ marketingConsent: true }).where(eq(leads.id, lead.id));
    const count = await adminReq(mgr, 'POST', '/email/campaigns/count', { leadIds: [lead.id] });
    expect((await count.json()).data).toEqual({ picked: 1, canEmail: 0 });
    expect((await app.request(`/api/v1/email/unsubscribe/${lead.unsubscribeToken}`)).status).toBe(404);
    const list = await (await adminReq(mgr, 'GET', `/leads?siteId=${siteId}&canEmail=no`)).json();
    expect(list.data.map((l: { id: string }) => l.id)).toContain(lead.id);
  });

  it('the sales email shows the project type, and N/A for a missing email', () => {
    const lead = { fullName: 'V', email: null, message: 'Hi', projectType: 'Next.js <app>' };
    const { html } = leadEmail(lead as unknown as Lead, 'Portfolio');
    expect(html).toContain('Project type:</strong> Next.js &lt;app&gt;');
    expect(html).toContain('Email:</strong> N/A');
  });
});
