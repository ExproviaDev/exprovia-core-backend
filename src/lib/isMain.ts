import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// true when this file was started directly (tsx src/db/migrate.ts, node dist/migrate.js),
// false when it was imported (tests import runMigrations / seed).
export function isMain(metaUrl: string): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(fileURLToPath(metaUrl)) === realpathSync(entry);
  } catch {
    return false;
  }
}
