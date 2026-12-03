import { describe, it, expect } from 'vitest';
import { app } from '../src/app';

describe('app skeleton', () => {
  it('health is ok', async () => {
    const res = await app.request('/health');
    expect(res.status).toBe(200);
    expect((await res.json()).data.status).toBe('ok');
  });
  it('unknown route uses our error format', async () => {
    const res = await app.request('/nope');
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('NOT_FOUND');
    expect(typeof body.requestId).toBe('string');
  });
});
