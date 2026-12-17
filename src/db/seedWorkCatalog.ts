import { db, queryClient } from '../config/db';
import { isMain } from '../lib/isMain';
import { workIntegrations, workTechnologies, workTechnologyAlternatives } from './schema';

/*
 * A small Work catalog for local work and tests: a few features, technologies and plugins.
 * Run on its own: pnpm db:seed:work-catalog
 */

const TECHNOLOGIES = [
  {
    slug: 'aws',
    name: 'AWS',
    layer: 'Platform',
    summary: 'Cloud infrastructure that scales with traffic and keeps the site available.',
    whyUsed: 'Managed storage, a CDN and computing power that grow with traffic.',
    compareNote: 'Shared hosting costs less but cannot scale or isolate resources in the same way.',
    alternatives: ['Shared hosting'],
  },
  {
    slug: 'nextjs',
    name: 'Next.js',
    layer: 'Platform',
    summary: 'A React framework that serves fast, pre-rendered pages.',
    whyUsed:
      'Pages render on the server or ahead of time, so they load fast and read well for search engines.',
    compareNote: 'Every page and feature is coded to fit, with no theme or plugin limits.',
    alternatives: ['WordPress themes', 'Gatsby'],
  },
  {
    slug: 'wordpress',
    name: 'WordPress',
    layer: 'Platform',
    summary: 'A content management system the team can edit on their own.',
    whyUsed: 'Editors manage pages and posts without a developer.',
    compareNote: 'A site builder is quicker to start but harder to extend.',
    alternatives: ['Wix', 'Squarespace'],
  },
  {
    slug: 'react',
    name: 'React',
    layer: 'JavaScript library',
    summary: 'Builds fast, interactive interfaces from reusable components.',
    whyUsed: 'Complex, interactive pages stay consistent and easy to extend.',
    compareNote: 'Plain scripts get hard to manage as interactions grow.',
    alternatives: ['jQuery scripts'],
  },
  {
    slug: 'tailwind-css',
    name: 'Tailwind CSS',
    layer: 'CSS framework',
    summary: 'A utility-first CSS framework for custom designs.',
    whyUsed: 'The design system stays consistent and unused CSS is removed from the build.',
    compareNote: 'It does not impose a look, so the design stays fully custom.',
    alternatives: ['Bootstrap'],
  },
];

const PLUGINS = [
  {
    slug: 'formassembly',
    name: 'FormAssembly',
    note: 'Enterprise forms connected to Salesforce.',
  },
  {
    slug: 'awin',
    name: 'AWIN',
    note: 'Affiliate partner tracking and payouts.',
  },
  {
    slug: 'convert',
    name: 'Convert',
    note: 'A/B tests to compare page versions.',
  },
  {
    slug: 'cookieyes',
    name: 'CookieYes',
    note: 'Cookie consent banner for privacy laws.',
  },
  { slug: 'igodigital', name: 'iGoDigital', note: null },
];

export async function seedWorkCatalog() {
  if (process.env.NODE_ENV === 'production') throw new Error('Do not seed the Work catalog in production');

  const techRows = await db
    .insert(workTechnologies)
    .values(TECHNOLOGIES.map(({ alternatives: _a, ...t }) => t))
    .onConflictDoNothing()
    .returning({ id: workTechnologies.id, slug: workTechnologies.slug });
  const alternatives = techRows.flatMap((row) =>
    (TECHNOLOGIES.find((t) => t.slug === row.slug)?.alternatives ?? []).map((name, position) => ({
      technologyId: row.id,
      name,
      position,
    })),
  );
  if (alternatives.length) await db.insert(workTechnologyAlternatives).values(alternatives);

  await db.insert(workIntegrations).values(PLUGINS).onConflictDoNothing();

  return {
    technologies: TECHNOLOGIES.length,
    plugins: PLUGINS.length,
  };
}

if (isMain(import.meta.url)) {
  console.log('Seeded the Work catalog', await seedWorkCatalog());
  await queryClient.end();
}
