import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { app } from '../src/app';
import { db } from '../src/config/db';
import { sign } from 'hono/jwt';
import { env } from '../src/config/env';
import { adminSessions, sites, users } from '../src/db/schema';
import { sha256 } from '../src/lib/crypto';
import { DEV_PASSWORD } from '../src/db/seed';
import { SiteRegistry } from '../src/services/siteRegistry.service';
import { adminReq, loginAs } from './helpers';

const login = (email: string, password: string) =>
  app.request('/api/v1/admin/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });

describe('admin auth', () => {
  let admin: string;
  beforeAll(async () => {
    admin = await loginAs('admin@exprovia.test');
  });

  it('rejects wrong password', async () => {
    const res = await login('admin@exprovia.test', 'nope');
    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe('INVALID_CREDENTIALS');
  });

  it('sets an HttpOnly cookie and /me returns the user', async () => {
    const res0 = await login('admin@exprovia.test', DEV_PASSWORD);
    expect(res0.headers.get('set-cookie')).toMatch(/^exp_admin=.+HttpOnly/);
    expect(admin).toMatch(/^exp_admin=/);
    const res = await adminReq(admin, 'GET', '/auth/me');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.email).toBe('admin@exprovia.test');
    expect(body.data.passwordHash).toBeUndefined();
  });

  it('needs login', async () => {
    expect((await app.request('/api/v1/admin/sites')).status).toBe(401);
    expect((await app.request('/api/v1/admin/auth/me')).status).toBe(401);
  });

  it('logout clears the cookie', async () => {
    const res = await adminReq(admin, 'POST', '/auth/logout');
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toMatch(/exp_admin=;.*Max-Age=0/);
  });
});

describe('logout ends the token, not just the cookie', () => {
  const me = (headers: Record<string, string>) => app.request('/api/v1/admin/auth/me', { headers });
  const asCookie = (cookie: string) => ({ cookie });
  const asBearer = (cookie: string) => ({ authorization: `Bearer ${cookie.slice('exp_admin='.length)}` });

  it.each(['admin@exprovia.test', 'writer@exprovia.test', 'leads@exprovia.test'])(
    '%s: the logged-out token gets 401 as a cookie and as a Bearer header',
    async (email) => {
      const token = await loginAs(email);
      expect((await me(asCookie(token))).status).toBe(200);
      expect((await me(asBearer(token))).status).toBe(200);

      expect((await adminReq(token, 'POST', '/auth/logout')).status).toBe(200);

      for (const res of [await me(asCookie(token)), await me(asBearer(token))]) {
        expect(res.status).toBe(401);
        expect((await res.json()).error.code).toBe('UNAUTHORIZED');
      }
      // and logging in again works
      expect((await me(asCookie(await loginAs(email)))).status).toBe(200);
    },
  );

  it('logout with a Bearer header ends that token too', async () => {
    const token = await loginAs('writer@exprovia.test');
    const out = await app.request('/api/v1/admin/auth/logout', { method: 'POST', headers: asBearer(token) });
    expect(out.status).toBe(200);
    expect((await me(asCookie(token))).status).toBe(401);
  });

  it('logout ends only this device: the same user on another device stays logged in', async () => {
    const laptop = await loginAs('leads@exprovia.test');
    const phone = await loginAs('leads@exprovia.test');

    expect((await adminReq(laptop, 'POST', '/auth/logout')).status).toBe(200);
    expect((await me(asCookie(laptop))).status).toBe(401);
    expect((await me(asCookie(phone))).status).toBe(200);
    expect((await me(asBearer(phone))).status).toBe(200);
  });

  it('logging out again with an ended token does not touch the newer session', async () => {
    const old = await loginAs('leads@exprovia.test');
    expect((await adminReq(old, 'POST', '/auth/logout')).status).toBe(200);
    const fresh = await loginAs('leads@exprovia.test');

    expect((await adminReq(old, 'POST', '/auth/logout')).status).toBe(200);
    expect((await me(asCookie(fresh))).status).toBe(200);
  });

  it('login clears expired sessions', async () => {
    const [user] = await db.select().from(users).where(eq(users.email, 'leads@exprovia.test'));
    const [stale] = await db
      .insert(adminSessions)
      .values({ userId: user!.id, expiresAt: new Date(Date.now() - 60_000) })
      .returning();
    await loginAs('leads@exprovia.test');
    expect(await db.select().from(adminSessions).where(eq(adminSessions.id, stale!.id))).toHaveLength(0);
  });

  it('logout without a token, or with a broken one, still answers 200 and clears the cookie', async () => {
    for (const headers of [{}, { cookie: 'exp_admin=not-a-jwt' }] as Record<string, string>[]) {
      const res = await app.request('/api/v1/admin/auth/logout', { method: 'POST', headers });
      expect(res.status).toBe(200);
      expect(res.headers.get('set-cookie')).toMatch(/exp_admin=;.*Max-Age=0/);
    }
  });

  it('a token without a session (made before this change) is refused', async () => {
    const [user] = await db.select().from(users).where(eq(users.email, 'admin@exprovia.test'));
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const token = await sign({ sub: user!.id, role: user!.role, exp }, env.JWT_SECRET, 'HS256');
    expect((await me({ authorization: `Bearer ${token}` })).status).toBe(401);
  });
});

describe('sites admin', () => {
  let admin: string;
  let writer: string;
  let createdId: string | undefined;
  beforeAll(async () => {
    admin = await loginAs('admin@exprovia.test');
    writer = await loginAs('writer@exprovia.test');
  });
  afterAll(async () => {
    if (createdId) await db.delete(sites).where(eq(sites.id, createdId));
  });

  it('super admin can list sites, hash is hidden', async () => {
    const res = await adminReq(admin, 'GET', '/sites');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.length).toBe(6);
    expect(body.data[0].apiKeyHash).toBeUndefined();
  });

  it('writer cannot manage sites', async () => {
    expect((await adminReq(writer, 'GET', '/sites')).status).toBe(403);
  });

  it('create shows the key once, rotate kills the old key', async () => {
    const created = await adminReq(admin, 'POST', '/sites', {
      name: 'Test Site',
      slug: 'test-site',
      allowedOrigins: ['http://localhost:3010'],
    });
    expect(created.status).toBe(201);
    const site = (await created.json()).data;
    createdId = site.id;
    expect(site.apiKey).toMatch(/^exp_/);
    expect(site.apiKeyHash).toBeUndefined();

    const one = await (await adminReq(admin, 'GET', `/sites/${site.id}`)).json();
    expect(one.data.apiKey).toBeUndefined();

    const rotated = (await (await adminReq(admin, 'POST', `/sites/${site.id}/rotate-key`)).json()).data;
    expect(rotated.apiKey).not.toBe(site.apiKey);
    expect(await SiteRegistry.findByKeyHash(sha256(site.apiKey))).toBeNull();
    expect((await SiteRegistry.findByKeyHash(sha256(rotated.apiKey)))?.id).toBe(site.id);
  });

  it('patch changes only sent fields and rejects an empty body', async () => {
    const res = await adminReq(admin, 'PATCH', `/sites/${createdId}`, { name: 'Renamed' });
    expect(res.status).toBe(200);
    const data = (await res.json()).data;
    expect(data.name).toBe('Renamed');
    expect(data.allowedOrigins).toEqual(['http://localhost:3010']);
    expect(data.isActive).toBe(true);

    expect((await adminReq(admin, 'PATCH', `/sites/${createdId}`, {})).status).toBe(400);
  });

  it('rejects a wildcard origin', async () => {
    const res = await adminReq(admin, 'POST', '/sites', {
      name: 'Bad',
      slug: 'bad-site',
      allowedOrigins: ['*'],
    });
    expect(res.status).toBe(400);
  });
});

// শেষে রাখো: এই file-এর admin@ login-গুলোও একই email-এর গোনায় পড়ে
describe('login rate limit', () => {
  it('blocks after too many attempts with Retry-After', async () => {
    let last: Response | undefined;
    for (let i = 0; i < 11; i++) last = await login('admin@exprovia.test', 'wrong');
    expect(last!.status).toBe(429);
    expect(Number(last!.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('counts per email: changing the case does not get around it', async () => {
    expect((await login(' ADMIN@Exprovia.test ', 'wrong')).status).toBe(429);
  });

  it('one blocked email does not lock out the other admins', async () => {
    expect((await login('writer@exprovia.test', DEV_PASSWORD)).status).toBe(200);
  });
});
