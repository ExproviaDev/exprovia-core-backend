import { inArray } from 'drizzle-orm';
import { db, queryClient } from '../config/db';
import { sha256 } from '../lib/crypto';
import { isMain } from '../lib/isMain';
import { hashPassword } from '../lib/password';
import { sites, users, services, serviceCategories, contentSiteMappings } from './schema';
import { seedWorkCategories } from './seedWorkCategories';
import { seedWorkCatalog } from './seedWorkCatalog';
import { seedSolutions } from './seedSolutions';
import { seedInsights } from './seedInsights';
import { seedCaseStudies } from './seedCaseStudies';
import { seedReviews } from './seedReviews';
import { seedCareers } from './seedCareers';

export const DEV_PASSWORD = process.env.SEED_ADMIN_PASSWORD ?? 'DevPassword!2026';
export const devKey = (slug: string) => `exp_dev_${slug}`;

const SITE_DEFS = [
  { slug: 'exprovia-main', name: 'Exprovia Global', port: 3000 },
  { slug: 'portfolio-1', name: 'Portfolio One', port: 3002 },
  { slug: 'portfolio-2', name: 'Portfolio Two', port: 3003 },
  { slug: 'portfolio-3', name: 'Portfolio Three', port: 3004 },
  { slug: 'portfolio-4', name: 'Portfolio Four', port: 3005 },
  { slug: 'portfolio-5', name: 'Portfolio Five', port: 3006 },
];

export async function seed() {
  if (process.env.NODE_ENV === 'production') throw new Error('Do not run seed in production');

  // 1. Sites
  await db
    .insert(sites)
    .values(
      SITE_DEFS.map((s) => ({
        name: s.name,
        slug: s.slug,
        apiKeyHash: sha256(devKey(s.slug)),
        apiKeyPrefix: devKey(s.slug).slice(0, 14),
        allowedOrigins: [`http://localhost:${s.port}`],
        revalidationUrl: null,
        revalidationSecret: 'dev-revalidation-secret',
        aiSystemPrompt: `You are the assistant for ${s.name}.`,
      })),
    )
    .onConflictDoNothing();
  const allSites = await db.select().from(sites);
  const siteBySlug = new Map(allSites.map((s) => [s.slug, s]));
  const main = siteBySlug.get('exprovia-main')!;
  const p1 = siteBySlug.get('portfolio-1')!;

  // 2. Users (একই password সবার — শুধু dev)
  const passwordHash = await hashPassword(DEV_PASSWORD);
  await db
    .insert(users)
    .values([
      { email: 'admin@exprovia.test', name: 'Super Admin', role: 'SUPER_ADMIN', passwordHash },
      { email: 'writer@exprovia.test', name: 'Content Writer', role: 'CONTENT_WRITER', passwordHash },
      { email: 'leads@exprovia.test', name: 'Lead Manager', role: 'LEAD_MANAGER', passwordHash },
      { email: 'hr@exprovia.test', name: 'HR Manager', role: 'HR', passwordHash },
    ])
    .onConflictDoNothing();

  // Work industries (work_categories) and the Work catalog are shared by every project.
  const seededWorkCategories = await seedWorkCategories();
  const workCatalog = await seedWorkCatalog();

  // 3. Services — the 6 categories come from migration 0002; each service sits in one
  const cats = new Map((await db.select().from(serviceCategories)).map((c) => [c.slug, c]));
  const svcDefs = [
    { slug: 'custom-software', title: 'Custom Software', iconName: 'LuCode', category: 'ai-web-product' },
    {
      slug: 'cloud-architecture',
      title: 'Cloud Architecture & DevOps',
      iconName: 'LuDatabase',
      category: 'ai-integration-data',
    },
    { slug: 'ai-automation', title: 'AI Automation', iconName: 'LuSparkles', category: 'ai-agents' },
  ] as const;
  await db
    .insert(services)
    .values(
      svcDefs.map(({ category, ...s }, i) => ({
        ...s,
        shortDescription: `${s.title} for growing teams.`,
        categoryId: cats.get(category)!.id,
        categoryPosition: i,
        cardPoints: ['Fixed scope', 'Weekly demos', 'You own the code'],
        status: 'published' as const,
        publishedAt: new Date(),
        metaTitle: `${s.title} | Exprovia`,
        metaDescription: `${s.title} services by Exprovia.`,
        keywords: [s.title.toLowerCase()],
        ctaLabel: 'Book a free consultation',
        ctaHref: '/#contact',
        heroHeading: s.title,
        heroIntro: `${s.title} for growing teams.`,
      })),
    )
    .onConflictDoNothing();
  const svcRows = await db
    .select()
    .from(services)
    .where(
      inArray(
        services.slug,
        svcDefs.map((s) => s.slug),
      ),
    );
  const svc = new Map(svcRows.map((s) => [s.slug, s]));

  // 5. Case studies: see seedCaseStudies (after the solutions)

  // 6. Mappings — main site সব পায়, portfolio-1 শুধু custom-software
  const mapRows = [
    ...svcRows.map((s, i) => ({
      siteId: main.id,
      entityType: 'SERVICE' as const,
      entityId: s.id,
      displayOrder: i + 1,
      isFeatured: i === 0,
    })),
    {
      siteId: p1.id,
      entityType: 'SERVICE' as const,
      entityId: svc.get('custom-software')!.id,
      displayOrder: 1,
    },
  ];
  await db.insert(contentSiteMappings).values(mapRows).onConflictDoNothing();

  // Main services: on every website, featured (home page cards), in the Main services order
  const catRows = await db
    .select({ id: serviceCategories.id, position: serviceCategories.position })
    .from(serviceCategories);
  if (catRows.length)
    await db
      .insert(contentSiteMappings)
      .values(
        allSites.flatMap((s) =>
          catRows.map((c) => ({
            siteId: s.id,
            entityType: 'SERVICE_CATEGORY' as const,
            entityId: c.id,
            displayOrder: c.position + 1,
            isFeatured: true,
          })),
        ),
      )
      .onConflictDoNothing();

  // 7. Solutions — groups and pages from the website mock, on every site
  const solutions = await seedSolutions(allSites.map((s) => s.id));
  const insights = await seedInsights(allSites.map((s) => s.id));
  const caseStudies = await seedCaseStudies(allSites.map((s) => s.id));
  const reviewsAdded = await seedReviews(allSites.map((s) => s.id));
  const careers = await seedCareers();

  return {
    sites: allSites.length,
    services: svcRows.length,
    workCategories: seededWorkCategories.length,
    workCatalog,
    solutions,
    insights,
    caseStudies,
    reviews: reviewsAdded,
    careers,
  };
}

if (isMain(import.meta.url)) {
  const result = await seed();
  const { missingServiceSlugs, ...solutionCounts } = result.solutions;
  console.log('✅ Seed done', { ...result, solutions: solutionCounts });
  if (missingServiceSlugs.length)
    console.log(
      `⚠️  Solutions: ${missingServiceSlugs.length} service slugs are not in the services table (left out of "Services involved"):
   ${missingServiceSlugs.join(', ')}`,
    );
  console.log('🔑 Dev site keys:');
  for (const s of SITE_DEFS) console.log(`   ${s.slug.padEnd(15)} ${devKey(s.slug)}`);
  console.log(`👤 Users: admin@ / writer@ / leads@exprovia.test  password: ${DEV_PASSWORD}`);
  await queryClient.end();
}
