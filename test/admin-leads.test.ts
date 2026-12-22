import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq, like } from 'drizzle-orm';
import { db } from '../src/config/db';
import { leadFormSettings, leads, sites } from '../src/db/schema';
import ExcelJS from 'exceljs';
import { adminReq, KEY_P1, loginAs, publicGet } from './helpers';

// Every lead here has an email at this domain, and every list call filters on it (?q=),
// so leads made by other test files never show up in the counts.
const DOMAIN = 'admin-leads.test';
const Q = `q=${DOMAIN}`;

type Row = { fullName: string; email: string; status: string; siteName: string };

describe('admin leads', () => {
  let leadsMgr: string;
  let writer: string;
  let admin: string;
  let mainId: string;
  let p1Id: string;
  const ids: Record<string, string> = {};

  const list = async (query: string, who = leadsMgr) => {
    const res = await adminReq(who, 'GET', `/leads?${Q}&${query}`);
    expect(res.status).toBe(200);
    return res.json() as Promise<{
      data: Row[];
      meta: { total: number; nextCursor: string | null; prevCursor: string | null };
    }>;
  };
  const names = (rows: Row[]) => rows.map((r) => r.fullName);

  beforeAll(async () => {
    [leadsMgr, writer, admin] = await Promise.all([
      loginAs('leads@exprovia.test'),
      loginAs('writer@exprovia.test'),
      loginAs('admin@exprovia.test'),
    ]);
    const all = await db.select({ id: sites.id, slug: sites.slug }).from(sites);
    mainId = all.find((s) => s.slug === 'exprovia-main')!.id;
    p1Id = all.find((s) => s.slug === 'portfolio-1')!.id;
    const base = { sourcePageUrl: 'https://exprovia.com/contact', message: 'Please call me back.' };
    const rows = await db
      .insert(leads)
      .values([
        {
          ...base,
          sourceSiteId: mainId,
          fullName: 'Alice Main',
          email: `alice@${DOMAIN}`,
          createdAt: new Date('2026-11-01T10:00:00Z'),
          thirdPartySyncStatus: 'SYNCED',
        },
        {
          ...base,
          sourceSiteId: mainId,
          fullName: 'Bob Main',
          email: `bob@${DOMAIN}`,
          status: 'PROCESSED',
          createdAt: new Date('2026-11-15T10:00:00Z'),
          thirdPartySyncStatus: 'FAILED',
        },
        {
          ...base,
          sourceSiteId: p1Id,
          fullName: '=HYPERLINK("http://evil.example","click")',
          email: `formula@${DOMAIN}`,
          phone: '+1234567890',
          message: 'Says "hi", with a comma',
          createdAt: new Date('2026-11-30T23:59:00Z'),
          thirdPartySyncStatus: 'SKIPPED',
        },
      ])
      .returning({ id: leads.id, email: leads.email });
    for (const r of rows) ids[r.email!.split('@')[0]!] = r.id;
  });

  afterAll(async () => {
    await db.delete(leads).where(like(leads.email, `%@${DOMAIN}`));
  });

  it('lists newest first with the site name', async () => {
    const res = await list('');
    expect(res.meta.total).toBe(3);
    expect(res.data.map((r) => r.email)).toEqual([`formula@${DOMAIN}`, `bob@${DOMAIN}`, `alice@${DOMAIN}`]);
    expect(res.data[0]!.siteName).toBe('Portfolio One');
  });

  it('filters by site, status, sync status and dates', async () => {
    expect(names((await list(`siteId=${mainId}`)).data)).toEqual(['Bob Main', 'Alice Main']);
    expect(names((await list('status=PROCESSED')).data)).toEqual(['Bob Main']);
    expect(names((await list('syncStatus=FAILED')).data)).toEqual(['Bob Main']);
    expect(names((await list('from=2026-11-10T00:00:00Z&to=2026-11-20T00:00:00Z')).data)).toEqual([
      'Bob Main',
    ]);
    // "to" as the end of a day still includes a lead at 23:59 that day
    expect((await list('from=2026-11-30T00:00:00.000Z&to=2026-11-30T23:59:59.999Z')).meta.total).toBe(1);
    expect((await list(`siteId=${mainId}&status=NEW`)).meta.total).toBe(1);
  });

  it('searches name or email, sorts by a whitelisted column, and pages', async () => {
    const res = await adminReq(leadsMgr, 'GET', '/leads?q=bob@admin');
    expect(names((await res.json()).data)).toEqual(['Bob Main']);
    // the place of "=…" among letters depends on the DB collation, so compare only Alice and Bob
    const page1 = await list('sortBy=fullName&sortOrder=asc&limit=2');
    const page2 = await list(`sortBy=fullName&sortOrder=asc&limit=2&cursor=${page1.meta.nextCursor}`);
    const all = [...names(page1.data), ...names(page2.data)];
    expect(new Set(all).size).toBe(3); // nothing twice, nothing lost between pages
    expect(all.indexOf('Alice Main')).toBeLessThan(all.indexOf('Bob Main'));
    const desc = names((await list('sortBy=fullName&sortOrder=desc')).data);
    expect(desc.indexOf('Bob Main')).toBeLessThan(desc.indexOf('Alice Main'));
    expect(page2.meta).toMatchObject({ total: 3, nextCursor: null });
    expect(page2.meta.prevCursor).toEqual(expect.any(String));
  });

  it('rejects from > to, an unknown sort column and a bad status', async () => {
    for (const bad of ['from=2026-12-02&to=2026-12-01', 'sortBy=email', 'status=WON', 'siteId=abc'])
      expect((await adminReq(leadsMgr, 'GET', `/leads?${bad}`)).status).toBe(400);
  });

  it('exports CSV with the same filters, opens in Excel, and never runs a formula', async () => {
    const res = await adminReq(leadsMgr, 'GET', `/leads/export.csv?${Q}&siteId=${p1Id}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('content-disposition')).toMatch(
      /^attachment; filename="leads-\d{4}-\d{2}-\d{2}\.csv"$/,
    );
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // UTF-8 BOM, so Excel reads UTF-8 (text() would hide it)
    const lines = new TextDecoder().decode(bytes).split('\r\n');
    expect(lines[0]).toBe(
      '"id","site","fullName","email","phone","company","serviceInterest","goal","budget","projectType","marketingConsent","unsubscribed","status","sync","sourcePageUrl","message","utmSource","utmMedium","utmCampaign","createdAt"',
    );
    expect(lines).toHaveLength(2); // header + the one portfolio-1 lead
    expect(lines[1]).toContain(`"'=HYPERLINK(""http://evil.example"",""click"")"`);
    expect(lines[1]).toContain(`"'+1234567890"`);
    expect(lines[1]).toContain('"Says ""hi"", with a comma"');
    expect(lines[1]).toContain('"2026-11-30T23:59:00.000Z"');
  });

  it('exports a real Excel file with the same rows; a formula stays plain text', async () => {
    const res = await adminReq(leadsMgr, 'GET', `/leads/export.xlsx?${Q}&siteId=${p1Id}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(res.headers.get('content-disposition')).toMatch(
      /^attachment; filename="leads-\d{4}-\d{2}-\d{2}\.xlsx"$/,
    );
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(await res.arrayBuffer());
    const sheet = book.getWorksheet('Leads')!;
    expect(sheet.rowCount).toBe(2); // header + the one portfolio-1 lead
    const cells = (n: number) => (sheet.getRow(n).values as unknown[]).slice(1);
    expect(cells(1)).toEqual([
      'id',
      'site',
      'fullName',
      'email',
      'phone',
      'company',
      'serviceInterest',
      'goal',
      'budget',
      'projectType',
      'marketingConsent',
      'unsubscribed',
      'status',
      'sync',
      'sourcePageUrl',
      'message',
      'utmSource',
      'utmMedium',
      'utmCampaign',
      'createdAt',
    ]);
    const name = sheet.getRow(2).getCell(3);
    expect(name.formula).toBeUndefined();
    expect(name.text).toBe('=HYPERLINK("http://evil.example","click")');
    expect(sheet.getRow(2).getCell(5).text).toBe('+1234567890'); // a phone stays as typed
    expect(sheet.getRow(2).getCell(20).value).toEqual(new Date('2026-11-30T23:59:00.000Z'));
  });

  it('opens one lead, and changes its status', async () => {
    const one = await (await adminReq(leadsMgr, 'GET', `/leads/${ids.alice}`)).json();
    expect(one.data).toMatchObject({ fullName: 'Alice Main', siteName: 'Exprovia Global', status: 'NEW' });

    const patched = await adminReq(leadsMgr, 'PATCH', `/leads/${ids.alice}`, { status: 'ARCHIVED' });
    expect((await patched.json()).data.status).toBe('ARCHIVED');
    expect((await adminReq(leadsMgr, 'PATCH', `/leads/${ids.alice}`, { status: 'WON' })).status).toBe(400);
    const missing = '00000000-0000-4000-8000-000000000000';
    expect((await adminReq(leadsMgr, 'GET', `/leads/${missing}`)).status).toBe(404);
    expect((await adminReq(leadsMgr, 'PATCH', `/leads/${missing}`, { status: 'NEW' })).status).toBe(404);
  });

  it('retries a failed CRM sync; a synced lead is refused', async () => {
    const res = await adminReq(leadsMgr, 'POST', `/leads/${ids.bob}/retry-sync`);
    expect(res.status).toBe(202);
    expect((await res.json()).data).toEqual({ queued: true });
    // no CRM URL in tests → the retry ends as SKIPPED
    const end = Date.now() + 3000;
    let status = '';
    while (Date.now() < end) {
      [{ status }] = (await db
        .select({ status: leads.thirdPartySyncStatus })
        .from(leads)
        .where(eq(leads.id, ids.bob!))) as [{ status: string }];
      if (status !== 'PENDING') break;
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(status).toBe('SKIPPED');

    const synced = await adminReq(leadsMgr, 'POST', `/leads/${ids.alice}/retry-sync`);
    expect(synced.status).toBe(409);
    expect((await synced.json()).error.code).toBe('ALREADY_SYNCED');
    const missing = '00000000-0000-4000-8000-000000000000';
    expect((await adminReq(leadsMgr, 'POST', `/leads/${missing}/retry-sync`)).status).toBe(404);
  });

  it('gives a lead manager the site filter list without keys or origins', async () => {
    const res = await adminReq(leadsMgr, 'GET', '/leads/sites');
    expect(res.status).toBe(200);
    const { data } = (await res.json()) as { data: Record<string, unknown>[] };
    expect(data.find((s) => s.id === mainId)).toEqual({
      id: mainId,
      name: 'Exprovia Global',
      isActive: true,
    });
    for (const s of data) expect(Object.keys(s).sort()).toEqual(['id', 'isActive', 'name']);
  });

  it('saves budget choices for a website and keeps the reserved option automatic', async () => {
    const [before] = await db
      .select({
        budgetOptions: leadFormSettings.budgetOptions,
        serviceCategoryIds: leadFormSettings.serviceCategoryIds,
      })
      .from(leadFormSettings)
      .where(eq(leadFormSettings.siteId, p1Id));
    try {
      const current = await adminReq(leadsMgr, 'GET', `/leads/form-options/${p1Id}`);
      expect(current.status).toBe(200);
      const currentData = (await current.json()).data as {
        availableServices: { id: string; name: string }[];
      };
      expect(Array.isArray(currentData.availableServices)).toBe(true);
      const selectedServices = currentData.availableServices.slice(0, 1).map((service) => service.id);
      const saved = await adminReq(leadsMgr, 'PUT', `/leads/form-options/${p1Id}`, {
        serviceCategoryIds: selectedServices,
        budgetOptions: ['Under $5k', '$5k–$20k'],
      });
      expect(saved.status).toBe(200);
      expect((await saved.json()).data.budgetOptions).toEqual(['Under $5k', '$5k–$20k']);
      const refreshed = await adminReq(leadsMgr, 'GET', `/leads/form-options/${p1Id}`);
      expect((await refreshed.json()).data.serviceCategoryIds).toEqual(selectedServices);
      const publicResponse = await publicGet('/leads/form-options', KEY_P1);
      const publicOptions = (await publicResponse.json()).data;
      expect(publicOptions.serviceOptions.at(-1)).toEqual({ value: 'not-sure-yet', label: 'Not sure yet' });
      expect(publicOptions.budgetOptions).toEqual(['Under $5k', '$5k–$20k', 'Not sure yet']);
      expect(
        (
          await adminReq(leadsMgr, 'PUT', `/leads/form-options/${p1Id}`, {
            serviceCategoryIds: [],
            budgetOptions: ['Not sure yet'],
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await adminReq(leadsMgr, 'PUT', `/leads/form-options/${p1Id}`, {
            serviceCategoryIds: ['00000000-0000-4000-8000-000000000000'],
            budgetOptions: [],
          })
        ).status,
      ).toBe(400);
    } finally {
      if (before) {
        await db
          .update(leadFormSettings)
          .set({
            budgetOptions: before.budgetOptions,
            serviceCategoryIds: before.serviceCategoryIds,
          })
          .where(eq(leadFormSettings.siteId, p1Id));
      } else {
        await db.delete(leadFormSettings).where(eq(leadFormSettings.siteId, p1Id));
      }
    }
  });

  it('lead manager and super admin only; a content writer gets 403', async () => {
    for (const [method, path] of [
      ['GET', '/leads'],
      ['GET', '/leads/sites'],
      ['GET', '/leads/export.csv'],
      ['GET', '/leads/export.xlsx'],
      ['GET', `/leads/${ids.alice}`],
      ['PATCH', `/leads/${ids.alice}`],
      ['POST', `/leads/${ids.bob}/retry-sync`],
    ] as const)
      expect(
        (await adminReq(writer, method, path, method === 'PATCH' ? { status: 'NEW' } : undefined)).status,
      ).toBe(403);
    expect((await list('', admin)).meta.total).toBe(3);
  });
});
