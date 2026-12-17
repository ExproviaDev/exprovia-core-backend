import { inArray } from 'drizzle-orm';
import { db, queryClient } from '../config/db';
import { isMain } from '../lib/isMain';
import {
  workIntegrationGroups,
  workIntegrations,
  workTechnologies,
  workTechnologyAlternatives,
} from './schema';

/*
 * A small Work catalog for local work and tests: a few features, technologies and plugins.
 * The plugin stages also come from migration 0034, so every database has them.
 * Run on its own: pnpm db:seed:work-catalog
 */

const STAGES = [
  {
    slug: 'forms-lead-capture',
    stage: 'Capture enquiries',
    name: 'Forms & lead capture',
    description: 'Contact, enquiry and sign-up forms.',
    icon: 'LuClipboardList',
  },
  {
    slug: 'email-crm-partners',
    stage: 'Follow up',
    name: 'Email, CRM & partners',
    description: 'Email marketing, CRM, customer messaging and affiliates.',
    icon: 'LuMail',
  },
  {
    slug: 'testing-conversion',
    stage: 'Improve conversions',
    name: 'Testing & conversion',
    description: 'A/B tests, pop-ups and opt-in prompts.',
    icon: 'LuFlaskConical',
  },
  {
    slug: 'security-privacy',
    stage: 'Stay safe',
    name: 'Security & privacy',
    description: 'Firewall, spam protection and cookie consent.',
    icon: 'LuShieldCheck',
  },
];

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
    stage: 'forms-lead-capture',
  },
  {
    slug: 'awin',
    name: 'AWIN',
    note: 'Affiliate partner tracking and payouts.',
    stage: 'email-crm-partners',
  },
  {
    slug: 'convert',
    name: 'Convert',
    note: 'A/B tests to compare page versions.',
    stage: 'testing-conversion',
  },
  {
    slug: 'cookieyes',
    name: 'CookieYes',
    note: 'Cookie consent banner for privacy laws.',
    stage: 'security-privacy',
  },
  { slug: 'igodigital', name: 'iGoDigital', note: null, stage: null },
];

export async function seedWorkCatalog() {
  if (process.env.NODE_ENV === 'production') throw new Error('Do not seed the Work catalog in production');

  await db
    .insert(workIntegrationGroups)
    .values(STAGES.map((s, position) => ({ ...s, position })))
    .onConflictDoNothing();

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

  const stages = await db
    .select({ id: workIntegrationGroups.id, slug: workIntegrationGroups.slug })
    .from(workIntegrationGroups)
    .where(
      inArray(
        workIntegrationGroups.slug,
        STAGES.map((s) => s.slug),
      ),
    );
  await db
    .insert(workIntegrations)
    .values(
      PLUGINS.map(({ stage, ...p }) => ({ ...p, groupId: stages.find((s) => s.slug === stage)?.id ?? null })),
    )
    .onConflictDoNothing();

  return {
    technologies: TECHNOLOGIES.length,
    plugins: PLUGINS.length,
    stages: STAGES.length,
  };
}

if (isMain(import.meta.url)) {
  console.log('Seeded the Work catalog', await seedWorkCatalog());
  await queryClient.end();
}
