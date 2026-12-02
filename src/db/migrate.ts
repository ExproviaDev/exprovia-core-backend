import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { db, queryClient } from '../config/db';
import { isMain } from '../lib/isMain';

export async function runMigrations() {
  // Path is relative to the working directory: the project root locally, /app in Docker
  await migrate(db, { migrationsFolder: './src/db/migrations' });
}

if (isMain(import.meta.url)) {
  await runMigrations();
  console.log('✅ Migrations applied');
  await queryClient.end();
}
