import { sql } from 'drizzle-orm';
import { db, queryClient } from '../src/config/db';
import { runMigrations } from '../src/db/migrate';
import { seed } from '../src/db/seed';

// Runs once before all test files: clean exprovia_test and seed it fresh.
export default async function setup() {
  assertTestDatabase(process.env.DATABASE_URL);
  await runMigrations();
  await db.execute(sql`TRUNCATE leads, revalidation_logs, content_site_mappings,
    location_pages, services, case_studies, users, sites, solution_groups, solution_default_process,
    solution_default_process_steps RESTART IDENTITY CASCADE`);
  await seed();
  await queryClient.end();
}

// The TRUNCATE above empties users, sites and all content. Without .env.test, vitest falls back
// to .env, which may point at the dev database or even production, so refuse any database
// whose name does not end in _test.
function assertTestDatabase(url: string | undefined) {
  let name = '';
  try {
    name = url ? decodeURIComponent(new URL(url).pathname.slice(1)) : '';
  } catch {
    // unparsable URL: name stays empty and the check below refuses it
  }
  if (!name.endsWith('_test'))
    throw new Error(
      `Refusing to run tests: DATABASE_URL points at "${name || '(none)'}", not a *_test database. ` +
        'Create .env.test with DATABASE_URL=.../exprovia_test (see .env.example).',
    );
}
