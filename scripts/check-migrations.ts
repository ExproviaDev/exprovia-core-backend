// Fails when the Drizzle schema has changes that have no committed migration yet.
// drizzle-kit generate is a no-op when the schema and the migrations already match.
import { execSync } from 'node:child_process';

try {
  execSync('pnpm exec drizzle-kit generate', { stdio: 'pipe' });
} catch (err) {
  const e = err as { stdout?: Buffer; stderr?: Buffer };
  console.error(String(e.stdout ?? ''), String(e.stderr ?? ''));
  process.exit(1);
}

const dirty = execSync('git status --porcelain -- src/db/migrations').toString().trim();
if (dirty) {
  console.error('Schema changed but the migration is missing or not committed:');
  console.error(dirty);
  console.error('Fix: pnpm db:generate, check the SQL, pnpm db:migrate, then git add src/db/migrations');
  process.exit(1);
}
console.log('Migrations are up to date');
