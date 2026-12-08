import { inArray } from 'drizzle-orm';
import { db, queryClient } from '../config/db';
import { sha256 } from '../lib/crypto';
import { isMain } from '../lib/isMain';
import { hashPassword } from '../lib/password';
import {
  sites,
  users,
  services,
  serviceCategories,
  locationPages,
  caseStudies,
  contentSiteMappings,
  siteSections,
} from './schema';
import { seedSolutions } from './seedSolutions';
import { seedInsights } from './seedInsights';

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
    ])
    .onConflictDoNothing();

  // 3. Services — the 6 categories come from migration 0002; each service sits in one
  const cats = new Map((await db.select().from(serviceCategories)).map((c) => [c.slug, c]));
  const svcDefs = [
    { slug: 'custom-software', title: 'Custom Software', iconName: 'code', category: 'ai-web-product' },
    {
      slug: 'cloud-architecture',
      title: 'Cloud Architecture & DevOps',
      iconName: 'database',
      category: 'ai-integration-data',
    },
    { slug: 'ai-automation', title: 'AI Automation', iconName: 'spark', category: 'ai-agents' },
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

  // 4. Location pages (service × city)
  const cities = [
    { citySlug: 'new-york', cityName: 'New York', countryCode: 'US' },
    { citySlug: 'london', cityName: 'London', countryCode: 'GB' },
  ];
  const locValues = svcRows.flatMap((s) =>
    cities.map((c) => ({
      serviceId: s.id,
      ...c,
      fullSlug: `${s.slug}-${c.citySlug}`,
      localizedTitle: `${s.title} Services in ${c.cityName}`,
      localizedContentHtml: `<p>Serving ${c.cityName} teams with ${s.title}.</p>`,
      schemaJson: { '@context': 'https://schema.org', '@type': 'Service', areaServed: c.cityName },
    })),
  );
  await db.insert(locationPages).values(locValues).onConflictDoNothing();
  const locRows = await db.select().from(locationPages);

  // 5. Case studies
  await db
    .insert(caseStudies)
    .values([
      {
        slug: 'fintech-migration',
        clientName: 'FinTech Corp',
        title: 'Migrating Core Banking to Microservices',
        summary: 'Achieved 99.999% uptime with Hono & Postgres.',
        metrics: [{ label: 'Latency Reduction', value: '45ms' }],
      },
      {
        slug: 'retail-platform',
        clientName: 'Retail Co',
        title: 'Headless Commerce Rebuild',
        summary: 'Page loads 3x faster.',
        metrics: [{ label: 'Conversion', value: '+18%' }],
      },
    ])
    .onConflictDoNothing();
  const csRows = await db.select().from(caseStudies);

  // 6. Mappings — main site সব পায়, portfolio-1 শুধু custom-software + 1টা case study
  const mapRows = [
    ...svcRows.map((s, i) => ({
      siteId: main.id,
      entityType: 'SERVICE' as const,
      entityId: s.id,
      displayOrder: i + 1,
      isFeatured: i === 0,
    })),
    ...locRows.map((l, i) => ({
      siteId: main.id,
      entityType: 'LOCATION' as const,
      entityId: l.id,
      displayOrder: i + 1,
    })),
    ...csRows.map((c, i) => ({
      siteId: main.id,
      entityType: 'CASE_STUDY' as const,
      entityId: c.id,
      displayOrder: i + 1,
    })),
    {
      siteId: p1.id,
      entityType: 'SERVICE' as const,
      entityId: svc.get('custom-software')!.id,
      displayOrder: 1,
    },
    { siteId: p1.id, entityType: 'CASE_STUDY' as const, entityId: csRows[0]!.id, displayOrder: 1 },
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

  // 7. Sections — hero + megaMenu (main site)
  await db
    .insert(siteSections)
    .values([
      {
        siteId: main.id,
        sectionType: 'HOMEPAGE',
        sectionKey: 'hero',
        displayOrder: 1,
        content: { headline: 'Enterprise Systems Engineered for Scale' },
      },
      {
        siteId: main.id,
        sectionType: 'NAVIGATION',
        sectionKey: 'megaMenu',
        content: [
          { title: 'Services', items: svcRows.map((s) => ({ label: s.title, slug: `/services/${s.slug}` })) },
        ],
      },
    ])
    .onConflictDoNothing();

  // 8. Solutions — groups and pages from the website mock, on every site
  const solutions = await seedSolutions(allSites.map((s) => s.id));
  const insights = await seedInsights(allSites.map((s) => s.id));

  return { sites: allSites.length, services: svcRows.length, locations: locRows.length, solutions, insights };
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
