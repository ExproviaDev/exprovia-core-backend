import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { defineConfig } from 'vitest/config';

// .env first, .env.test overrides it, and real environment variables (CI) win over both.
const fromFile = (file: string): Record<string, string> =>
  existsSync(file) ? (parseEnv(readFileSync(file, 'utf8')) as Record<string, string>) : {};
const fileEnv = { ...fromFile('.env'), ...fromFile('.env.test') };
for (const [key, value] of Object.entries(fileEnv)) process.env[key] ??= value;
process.env.NODE_ENV = 'test';
// x-forwarded-for is read, so a test can act as many visitors (careers counts applicants by IP);
// a request without the header still counts as one visitor, as before
process.env.TRUST_PROXY = 'true';
// Tests never send real email, even when .env has Resend settings for local runs
delete process.env.RESEND_API_KEY;
delete process.env.RESEND_WEBHOOK_SECRET;
delete process.env.MARKETING_FROM;
delete process.env.MARKETING_REPLY_TO;

export default defineConfig({
  test: {
    globalSetup: ['./test/global-setup.ts'],
    // Every test file uses the same exprovia_test database, so run files one at a time.
    fileParallelism: false,
    testTimeout: 15_000,
  },
});
