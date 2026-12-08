import { sql } from 'drizzle-orm';
import { db, queryClient } from '../src/config/db';
import { runMigrations } from '../src/db/migrate';
import { seed } from '../src/db/seed';

// Runs once before all test files: clean exprovia_test and seed it fresh.
export default async function setup() {
  await runMigrations();
  await db.execute(sql`TRUNCATE leads, revalidation_logs, content_site_mappings, site_sections,
    location_pages, services, case_studies, users, sites, solution_groups, solution_default_process,
    solution_default_process_steps RESTART IDENTITY CASCADE`);
  await seed();
  await queryClient.end();
}
