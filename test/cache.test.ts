import { describe, it, expect } from 'vitest';
import { MemoryCache, cache, cached } from '../src/services/cache.service';

describe('memory cache', () => {
  it('never holds more than maxEntries, dropping the least recently used first', async () => {
    const c = new MemoryCache(3);
    await c.set('a', 1, 60);
    await c.set('b', 2, 60);
    await c.set('c', 3, 60);
    expect(await c.get('a')).toBe(1); // a is now the most recently used
    await c.set('d', 4, 60);
    expect(await c.get('b')).toBeNull(); // b was the oldest unused one
    expect([await c.get('a'), await c.get('c'), await c.get('d')]).toEqual([1, 3, 4]);
  });

  it('setting a key that is already there does not drop another entry', async () => {
    const c = new MemoryCache(2);
    await c.set('a', 1, 60);
    await c.set('b', 2, 60);
    await c.set('b', 3, 60);
    expect([await c.get('a'), await c.get('b')]).toEqual([1, 3]);
  });

  it('cached() does not store a null result (unknown slug)', async () => {
    const key = 'qa-cache:null';
    let calls = 0;
    const miss = async () => {
      calls++;
      return null;
    };
    await cached(key, 60, miss);
    await cached(key, 60, miss);
    expect(calls).toBe(2);
    expect(await cache.delByPrefix(key)).toBe(0); // nothing was stored
  });
});
