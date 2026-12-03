import { db } from '../config/db';
import { sites, type Site } from '../db/schema';

const TTL_MS = 60_000;
let byHash = new Map<string, Site>();
let knownOrigins = new Set<string>();
let loadedAt = 0;
let loading: Promise<void> | null = null;

async function load() {
  const rows = await db.select().from(sites);
  byHash = new Map(rows.map((s) => [s.apiKeyHash, s]));
  knownOrigins = new Set(rows.filter((s) => s.isActive).flatMap((s) => s.allowedOrigins));
  loadedAt = Date.now();
}

export const SiteRegistry = {
  /** দরকার হলে DB থেকে reload করে (একসাথে অনেক request এলেও একবারই query) */
  async ensure() {
    if (Date.now() - loadedAt < TTL_MS) return;
    loading ??= load().finally(() => {
      loading = null;
    });
    await loading;
  },
  async findByKeyHash(hash: string) {
    await this.ensure();
    return byHash.get(hash) ?? null;
  },
  /**
   * CORS preflight-এর জন্য — ensure() আগে চালাতে হবে।
   * শুধু active site-এর allowedOrigins-এ হুবহু লেখা origin চলে। কোনো wildcard ("*") নেই:
   * list-এর বাইরের কোনো website browser থেকে এই API ডাকতে পারবে না।
   */
  isKnownOrigin(origin: string) {
    return knownOrigins.has(origin);
  },
  /** site create/update/rotate-এর পরে call করবে */
  invalidate() {
    loadedAt = 0;
  },
};
