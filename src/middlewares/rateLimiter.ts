import type { Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { AppError } from '../lib/errors';
import { clientIp } from '../lib/clientIp';
import type { AppEnv } from '../types';

type Options = {
  /** আলাদা limit-এর আলাদা নাম (যেমন 'login', 'lead') — একটার গোনা অন্যটায় মেশে না */
  name: string;
  max: number;
  windowMs: number;
  /** কাকে গুনব — না দিলে client IP */
  key?: (c: Context<AppEnv>) => string | Promise<string>;
};

// Memory-তে রাখা: একটা container-এর জন্য ঠিক আছে। ২য় সপ্তাহে ২টা container হলে Redis লাগবে।
const hits = new Map<string, number[]>();

// ১ ঘণ্টা কোনো request না আসা key মুছে ফেলি (memory leak রোধ)
setInterval(() => {
  const now = Date.now();
  for (const [k, arr] of hits) if (!arr.length || now - arr[arr.length - 1]! > 3_600_000) hits.delete(k);
}, 60_000).unref?.();

/** Sliding window: শেষ windowMs-এর মধ্যে max-এর বেশি request হলে 429 + Retry-After */
export const rateLimit = ({ name, max, windowMs, key }: Options) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const id = `${name}:${key ? await key(c) : clientIp(c)}`;
    const now = Date.now();
    const recent = (hits.get(id) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= max) {
      const retryAfter = Math.ceil((windowMs - (now - recent[0]!)) / 1000);
      c.header('Retry-After', String(retryAfter));
      throw new AppError(429, 'RATE_LIMITED', 'Too many requests. Please try again later.', { retryAfter });
    }
    recent.push(now);
    hits.set(id, recent);
    await next();
  });
