import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { defineConfig } from 'vitest/config';

// .env first, .env.test overrides it, and real environment variables (CI) win over both.
const fromFile = (file: string): Record<string, string> =>
  existsSync(file) ? (parseEnv(readFileSync(file, 'utf8')) as Record<string, string>) : {};
const fileEnv = { ...fromFile('.env'), ...fromFile('.env.test') };
for (const [key, value] of Object.entries(fileEnv)) process.env[key] ??= value;
process.env.NODE_ENV = 'test';

export default defineConfig({
  test: {
    globalSetup: ['./test/global-setup.ts'],
    // Every test file uses the same exprovia_test database, so run files one at a time.
    fileParallelism: false,
    testTimeout: 15_000,
  },
});
