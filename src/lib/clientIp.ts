import type { Context } from 'hono';
import { getConnInfo } from '@hono/node-server/conninfo';
import { env } from '../config/env';

// Production-এ Render-এর proxy X-Forwarded-For-এর শেষে আসল client IP বসায়।
// TRUST_PROXY=false হলে header বিশ্বাস করি না (যে কেউ বানিয়ে পাঠাতে পারে)।
export function clientIp(c: Context): string {
  if (env.TRUST_PROXY) {
    const parts = (c.req.header('x-forwarded-for') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const last = parts.at(-1);
    if (last) return last;
  }
  try {
    return getConnInfo(c).remote.address ?? 'unknown';
  } catch {
    return 'unknown'; // test-এ (app.request) socket থাকে না
  }
}
