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

/**
 * The applicant's IP for careers applications. They reach us through the website's own server, which
 * holds the site key and puts the applicant's IP in x-forwarded-for; our proxy then adds that server's
 * IP at the end. So a request with no Origin (server to server, behind the site key) counts the one
 * before the last. A browser request (Origin set) counts the last, as clientIp does. Without this every
 * applicant would share the website server's IP and one limit.
 */
export function applicantIp(c: Context): string {
  if (env.TRUST_PROXY && !c.req.header('origin')) {
    const parts = (c.req.header('x-forwarded-for') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length >= 2) return parts.at(-2)!;
  }
  return clientIp(c);
}
