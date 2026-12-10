import { describe, it, expect } from 'vitest';
import { maskSecrets } from '../src/lib/logLine';

describe('request log', () => {
  it('hides the unsubscribe token, keeps the rest of the line', () => {
    expect(maskSecrets('<-- GET /api/v1/email/unsubscribe/abc123DEF_-x')).toBe(
      '<-- GET /api/v1/email/unsubscribe/***',
    );
    expect(maskSecrets('--> POST /api/v1/email/unsubscribe/abc123?x=1 200 4ms')).toBe(
      '--> POST /api/v1/email/unsubscribe/***?x=1 200 4ms',
    );
    expect(maskSecrets('--> GET /api/v1/public/services 200 3ms')).toBe(
      '--> GET /api/v1/public/services 200 3ms',
    );
  });
});
