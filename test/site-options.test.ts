import { describe, it, expect, beforeAll } from 'vitest';
import { asc } from 'drizzle-orm';
import { db } from '../src/config/db';
import { sites } from '../src/db/schema';
import { adminReq, loginAs } from './helpers';

// GET /admin/site-options: the website picker for content writers.
// /admin/sites is SUPER_ADMIN only (keys, origins, revalidation secret), so this one must never return them.
describe('admin site options', () => {
  let admin: string;
  let writer: string;
  let leadsMgr: string;

  beforeAll(async () => {
    [admin, writer, leadsMgr] = await Promise.all([
      loginAs('admin@exprovia.test'),
      loginAs('writer@exprovia.test'),
      loginAs('leads@exprovia.test'),
    ]);
  });

  it('gives a writer every website by name, with only id, name, slug and isActive', async () => {
    const res = await adminReq(writer, 'GET', '/site-options');
    expect(res.status).toBe(200);
    const { data } = await res.json();
    const all = await db.select({ id: sites.id }).from(sites).orderBy(asc(sites.name));
    expect(data.map((s: { id: string }) => s.id)).toEqual(all.map((s) => s.id));
    for (const site of data) expect(Object.keys(site).sort()).toEqual(['id', 'isActive', 'name', 'slug']);
  });

  it('lets a super admin in too', async () => {
    expect((await adminReq(admin, 'GET', '/site-options')).status).toBe(200);
  });

  it('keeps out a lead manager and anyone not signed in', async () => {
    expect((await adminReq(leadsMgr, 'GET', '/site-options')).status).toBe(403);
    expect((await adminReq('', 'GET', '/site-options')).status).toBe(401);
  });

  it('the old sections routes are gone', async () => {
    expect((await adminReq(writer, 'GET', '/sections/sites')).status).toBe(404);
  });
});
