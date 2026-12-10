import { inArray } from 'drizzle-orm';
import { db, queryClient } from '../config/db';
import { isMain } from '../lib/isMain';
import { workCategories } from './schema';

export const WORK_CATEGORY_DEFS = [
  { slug: 'ai-agents-assistants', name: 'AI agents & assistants' },
  { slug: 'web-platforms', name: 'Web platforms' },
  { slug: 'automation-documents', name: 'Automation & documents' },
  { slug: 'e-commerce', name: 'E-commerce' },
  { slug: 'mobile-apps', name: 'Mobile apps' },
] as const;

export async function seedWorkCategories() {
  if (process.env.NODE_ENV === 'production') throw new Error('Do not seed Work categories in production');

  await db
    .insert(workCategories)
    .values(
      WORK_CATEGORY_DEFS.map((category, position) => ({
        ...category,
        position,
        status: 'published' as const,
      })),
    )
    .onConflictDoNothing();

  return await db
    .select({ id: workCategories.id })
    .from(workCategories)
    .where(
      inArray(
        workCategories.slug,
        WORK_CATEGORY_DEFS.map((category) => category.slug),
      ),
    );
}

if (isMain(import.meta.url)) {
  const rows = await seedWorkCategories();
  console.log(`Seeded ${rows.length} Work categories`);
  await queryClient.end();
}
