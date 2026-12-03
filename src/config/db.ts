import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { env } from './env';
import * as schema from '../db/schema';

export const queryClient = postgres(env.DATABASE_URL, {
  max: env.isProd ? 10 : 5,
  onnotice: () => {}, // migration-এর NOTICE log চুপ রাখি
});

export const db = drizzle(queryClient, { schema });
export type DB = typeof db;
