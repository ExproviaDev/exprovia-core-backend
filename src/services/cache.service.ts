/**
 * সব cache এই interface দিয়ে যাবে।
 * ২য় সপ্তাহে শুধু RedisCache class লিখে `export const cache = new RedisCache()` করলেই হবে।
 */
export interface CacheStore {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown, ttlSec: number): Promise<void>;
  delByPrefix(prefix: string): Promise<number>;
}

// Bounded so random slugs or query values cannot grow it without limit: when full, the entry
// used least recently goes first (a Map keeps insertion order; get() moves a hit to the end).
export class MemoryCache implements CacheStore {
  private store = new Map<string, { value: unknown; expiresAt: number }>();

  constructor(private readonly maxEntries = 5000) {}

  async get<T>(key: string) {
    const hit = this.store.get(key);
    if (!hit) return null;
    if (hit.expiresAt < Date.now()) {
      this.store.delete(key);
      return null;
    }
    this.store.delete(key);
    this.store.set(key, hit);
    return hit.value as T;
  }
  async set(key: string, value: unknown, ttlSec: number) {
    this.store.delete(key);
    while (this.store.size >= this.maxEntries) {
      const oldest = this.store.keys().next().value;
      if (oldest === undefined) break;
      this.store.delete(oldest);
    }
    this.store.set(key, { value, expiresAt: Date.now() + ttlSec * 1000 });
  }
  async delByPrefix(prefix: string) {
    let n = 0;
    for (const k of this.store.keys())
      if (k.startsWith(prefix)) {
        this.store.delete(k);
        n++;
      }
    return n;
  }
}

export const cache: CacheStore = new MemoryCache();

export const siteCacheKey = (siteId: string, ...parts: string[]) => ['site', siteId, ...parts].join(':');

/**
 * cache-এ থাকলে সেটা, না থাকলে fn() চালিয়ে রেখে দেয়। fn() throw করলে (404) cache হয় না।
 * null (unknown slug) is not stored either: get() returns null for a miss, so it could never be a hit.
 */
export async function cached<T>(key: string, ttlSec: number, fn: () => Promise<T>): Promise<T> {
  const hit = await cache.get<T>(key);
  if (hit !== null) return hit;
  const value = await fn();
  if (value !== null && value !== undefined) await cache.set(key, value, ttlSec);
  return value;
}
