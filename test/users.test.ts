import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { inArray } from 'drizzle-orm';
import { app } from '../src/app';
import { db } from '../src/config/db';
import { users } from '../src/db/schema';
import { DEV_PASSWORD } from '../src/db/seed';
import { adminReq, loginAs } from './helpers';

const login = (email: string, password: string) =>
  app.request('/api/v1/admin/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });

describe('users admin', () => {
  let admin: string;
  let writer: string;
  let me: string;
  const created: string[] = [];

  beforeAll(async () => {
    admin = await loginAs('admin@exprovia.test');
    writer = await loginAs('writer@exprovia.test');
    me = (await (await adminReq(admin, 'GET', '/auth/me')).json()).data.id;
  });
  afterAll(async () => {
    if (created.length) await db.delete(users).where(inArray(users.id, created));
  });

  it('lists users without password hashes, with search and sort', async () => {
    const res = await adminReq(admin, 'GET', '/users?sortBy=email&sortOrder=asc');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.map((u: { email: string }) => u.email)).toEqual([
      'admin@exprovia.test',
      'hr@exprovia.test',
      'leads@exprovia.test',
      'writer@exprovia.test',
    ]);
    expect(body.meta.total).toBe(4);
    expect(body.data.every((u: object) => !('passwordHash' in u))).toBe(true);

    const found = await (await adminReq(admin, 'GET', '/users?q=writ')).json();
    expect(found.data).toHaveLength(1);
    // "_" is escaped, so it is not a wildcard
    expect((await (await adminReq(admin, 'GET', '/users?q=__')).json()).data).toHaveLength(0);
    expect((await adminReq(admin, 'GET', '/users?sortBy=passwordHash')).status).toBe(400);
  });

  it('creates a user, rejects a duplicate email', async () => {
    const body = {
      email: ' New.Writer@Example.TEST ',
      name: 'New Writer',
      role: 'CONTENT_WRITER',
      password: 'longpassword1',
    };
    const res = await adminReq(admin, 'POST', '/users', body);
    expect(res.status).toBe(201);
    const user = (await res.json()).data;
    created.push(user.id);
    expect(user.email).toBe('new.writer@example.test');
    expect(user.passwordHash).toBeUndefined();

    const dup = await adminReq(admin, 'POST', '/users', { ...body, email: 'new.writer@example.test' });
    expect(dup.status).toBe(409);
    expect((await dup.json()).error.code).toBe('CONFLICT');
  });

  it('password change works and ends the sessions opened with the old password', async () => {
    const id = created[0];
    const before = await login('new.writer@example.test', 'longpassword1');
    const oldCookie = before.headers.get('set-cookie')!.split(';')[0]!;
    expect((await adminReq(oldCookie, 'GET', '/auth/me')).status).toBe(200);

    expect((await adminReq(admin, 'PATCH', `/users/${id}`, { password: 'changedpass12' })).status).toBe(200);
    expect((await login('new.writer@example.test', 'longpassword1')).status).toBe(401);
    expect((await adminReq(oldCookie, 'GET', '/auth/me')).status).toBe(401);

    // a name or role change leaves the session alone
    const res = await login('new.writer@example.test', 'changedpass12');
    const cookie = res.headers.get('set-cookie')!.split(';')[0]!;
    expect((await adminReq(admin, 'PATCH', `/users/${id}`, { name: 'Renamed Writer' })).status).toBe(200);
    expect((await adminReq(cookie, 'GET', '/auth/me')).status).toBe(200);
  });

  it('disabling kills the old session, and enabling again does not bring it back', async () => {
    const id = created[0];
    const res = await login('new.writer@example.test', 'changedpass12');
    expect(res.status).toBe(200);
    const cookie = res.headers.get('set-cookie')!.split(';')[0]!;

    expect((await adminReq(admin, 'PATCH', `/users/${id}`, { isActive: false })).status).toBe(200);
    expect((await adminReq(cookie, 'GET', '/auth/me')).status).toBe(401);
    expect((await login('new.writer@example.test', 'changedpass12')).status).toBe(401);

    expect((await adminReq(admin, 'PATCH', `/users/${id}`, { isActive: true })).status).toBe(200);
    expect((await adminReq(cookie, 'GET', '/auth/me')).status).toBe(401);
    expect((await login('new.writer@example.test', 'changedpass12')).status).toBe(200);
  });

  it('cannot disable, demote or delete yourself', async () => {
    expect((await adminReq(admin, 'PATCH', `/users/${me}`, { isActive: false })).status).toBe(400);
    expect((await adminReq(admin, 'PATCH', `/users/${me}`, { role: 'CONTENT_WRITER' })).status).toBe(400);
    expect((await adminReq(admin, 'DELETE', `/users/${me}`)).status).toBe(400);
    expect((await adminReq(admin, 'PATCH', `/users/${me}`, { name: 'Super Admin' })).status).toBe(200);
  });

  it('changing your own password keeps you logged in here and ends your other devices', async () => {
    const otherDevice = await loginAs('admin@exprovia.test');
    expect((await adminReq(admin, 'PATCH', `/users/${me}`, { password: 'temporarypass12' })).status).toBe(
      200,
    );
    expect((await adminReq(admin, 'GET', '/auth/me')).status).toBe(200);
    expect((await adminReq(otherDevice, 'GET', '/auth/me')).status).toBe(401);
    // put the seed password back for the tests that follow
    expect((await adminReq(admin, 'PATCH', `/users/${me}`, { password: DEV_PASSWORD })).status).toBe(200);
  });

  it('rejects an empty patch, a bad id and an unknown id', async () => {
    expect((await adminReq(admin, 'PATCH', `/users/${created[0]}`, {})).status).toBe(400);
    expect((await adminReq(admin, 'PATCH', '/users/not-a-uuid', { name: 'X Y' })).status).toBe(400);
    expect((await adminReq(admin, 'DELETE', `/users/${crypto.randomUUID()}`)).status).toBe(404);
  });

  it('deletes another user', async () => {
    const id = created[0];
    expect((await adminReq(admin, 'DELETE', `/users/${id}`)).status).toBe(200);
    expect((await adminReq(admin, 'DELETE', `/users/${id}`)).status).toBe(404);
  });

  it('writer cannot manage users', async () => {
    expect((await adminReq(writer, 'GET', '/users')).status).toBe(403);
    expect((await adminReq(writer, 'POST', '/users', {})).status).toBe(403);
  });
});
