import { app } from '../src/app';
import { DEV_PASSWORD, devKey } from '../src/db/seed';

export const KEY_MAIN = devKey('exprovia-main');
export const KEY_P1 = devKey('portfolio-1');

export const publicGet = (path: string, key?: string, headers: Record<string, string> = {}) =>
  app.request(`/api/v1/public${path}`, { headers: { ...(key ? { 'x-site-key': key } : {}), ...headers } });

export async function loginAs(email: string) {
  const res = await app.request('/api/v1/admin/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: DEV_PASSWORD }),
  });
  if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status}`);
  return res.headers.get('set-cookie')!.split(';')[0]!; // "exp_admin=..."
}

export const adminReq = (cookie: string, method: string, path: string, body?: unknown) =>
  app.request(`/api/v1/admin${path}`, {
    method,
    headers: { cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
