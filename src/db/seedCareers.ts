import { eq, inArray } from 'drizzle-orm';
import { db, queryClient } from '../config/db';
import { isMain } from '../lib/isMain';
import { replaceJobLines, replaceQuestions } from '../services/careerJobRows.service';
import { seedCareerPage } from './seedCareerPage';
import { careerDepartments, careerJobs, careerJobSites, sites } from './schema';
import type { QuestionInput } from '../validators/career.validator';

/*
 * Careers demo data (dev, test, staging): departments, the 7 demo jobs of the careers spec, published
 * on exprovia-main only, and its careers page and application form. Made-up text, no real people. Safe to run again: what exists stays as it is.
 */

export const SEED_DEPARTMENTS = [
  { slug: 'ai-engineering', label: 'AI Engineering', tone: 'p' },
  { slug: 'engineering', label: 'Engineering', tone: 's' },
  { slug: 'design', label: 'Design', tone: 't' },
  { slug: 'delivery', label: 'Delivery', tone: 'p' },
] as const;

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

type DemoJob = {
  slug: string;
  title: string;
  department: (typeof SEED_DEPARTMENTS)[number]['slug'];
  workplace: 'remote' | 'hybrid' | 'on_site';
  employment: 'full_time' | 'part_time' | 'contract' | 'internship';
  level: string;
  experience: string;
  location: string;
  salary: string | null;
  base?: { currency: string; min: number; max: number; unit: 'YEAR' | 'MONTH' };
  city?: string;
  urgent?: boolean;
  postedDaysAgo: number;
  closesInDays: number | null;
  summary: string;
  skills: string[];
  questions?: QuestionInput[];
};

const DEMO_JOBS: DemoJob[] = [
  {
    slug: 'senior-ai-engineer',
    title: 'Senior AI Engineer (LLMs & Agents)',
    department: 'ai-engineering',
    workplace: 'remote',
    employment: 'full_time',
    level: 'Senior',
    experience: '5+ years',
    location: 'Anywhere (UTC-6 to UTC+6)',
    salary: '$90k – $130k / year',
    base: { currency: 'USD', min: 90000, max: 130000, unit: 'YEAR' },
    urgent: true,
    postedDaysAgo: 2,
    closesInDays: 60,
    summary: 'Design and ship LLM agents that do real work for our clients.',
    skills: ['Python', 'LLMs', 'RAG', 'TypeScript'],
    questions: [
      {
        key: 'notice-period',
        label: 'What is your notice period?',
        type: 'select',
        required: true,
        options: ['Immediately', '2 weeks', '1 month', 'More than 1 month'],
      },
    ],
  },
  {
    slug: 'full-stack-engineer',
    title: 'Full-Stack Engineer (Next.js & Node.js)',
    department: 'engineering',
    workplace: 'hybrid',
    employment: 'full_time',
    level: 'Mid-level',
    experience: '3+ years',
    location: 'Austin, TX',
    salary: '$70k – $95k / year',
    base: { currency: 'USD', min: 70000, max: 95000, unit: 'YEAR' },
    city: 'Austin',
    urgent: true,
    postedDaysAgo: 4,
    closesInDays: 45,
    summary: 'Build the web apps and APIs behind our AI products.',
    skills: ['Next.js', 'Node.js', 'TypeScript', 'PostgreSQL'],
  },
  {
    slug: 'ai-automation-engineer',
    title: 'AI Automation Engineer',
    department: 'ai-engineering',
    workplace: 'remote',
    employment: 'full_time',
    level: 'Mid-level',
    experience: '2+ years',
    location: 'Anywhere (UTC-6 to UTC+6)',
    salary: '$60k – $85k / year',
    postedDaysAgo: 6,
    closesInDays: 50,
    summary: 'Connect business tools with AI so routine work runs on its own.',
    skills: ['n8n', 'Python', 'APIs', 'LLMs'],
  },
  {
    slug: 'product-designer',
    title: 'Product Designer (UI/UX)',
    department: 'design',
    workplace: 'remote',
    employment: 'full_time',
    level: 'Mid-level',
    experience: '3+ years',
    location: 'Anywhere (UTC-6 to UTC+6)',
    salary: '$55k – $80k / year',
    postedDaysAgo: 8,
    closesInDays: 40,
    summary: 'Shape clear, friendly product experiences from research to launch.',
    skills: ['Figma', 'Design systems', 'Prototyping', 'UX research'],
  },
  {
    slug: 'mobile-engineer-react-native',
    title: 'Mobile Engineer (React Native)',
    department: 'engineering',
    workplace: 'remote',
    employment: 'full_time',
    level: 'Mid-level',
    experience: '3+ years',
    location: 'Anywhere (UTC-6 to UTC+6)',
    salary: null,
    postedDaysAgo: 10,
    closesInDays: null,
    summary: 'Build iOS and Android apps from one React Native codebase.',
    skills: ['React Native', 'TypeScript', 'Expo', 'REST'],
  },
  {
    slug: 'technical-project-manager',
    title: 'Technical Project Manager',
    department: 'delivery',
    workplace: 'hybrid',
    employment: 'full_time',
    level: 'Senior',
    experience: '5+ years',
    location: 'Austin, TX',
    salary: '$80k – $105k / year',
    city: 'Austin',
    postedDaysAgo: 12,
    closesInDays: 30,
    summary: 'Keep client projects on time, on scope and clearly communicated.',
    skills: ['Agile', 'Jira', 'Client communication', 'Scoping'],
  },
  {
    slug: 'ai-engineering-intern',
    title: 'AI Engineering Intern',
    department: 'ai-engineering',
    workplace: 'remote',
    employment: 'internship',
    level: 'Entry level',
    experience: 'Students & graduates',
    location: 'Anywhere (UTC-6 to UTC+6)',
    salary: 'Paid internship',
    postedDaysAgo: 1,
    closesInDays: 60,
    summary:
      'Learn to build AI products for real clients, paired with a senior engineer, in a three-month paid internship.',
    skills: ['Python', 'JavaScript', 'LLMs', 'Git'],
  },
];

const DEMO_LINES = {
  about: [
    'You will join a small team that builds AI products for real clients, with a senior engineer as your guide.',
    'We work in short cycles, ship often and talk to clients directly.',
  ],
  responsibilities: [
    'Build and test features from idea to production.',
    'Review code and share what you learn with the team.',
    'Write clear documentation for what you build.',
  ],
  requirements: [
    'Experience that fits the level of this role.',
    'Clear written English.',
    'Curiosity and care for the people who use what you build.',
  ],
  niceToHave: ['A portfolio or GitHub profile with your projects.'],
};

export async function seedCareers() {
  await db
    .insert(careerDepartments)
    .values(SEED_DEPARTMENTS.map((d, position) => ({ ...d, position })))
    .onConflictDoNothing();
  const departments = await db
    .select({ id: careerDepartments.id, slug: careerDepartments.slug })
    .from(careerDepartments)
    .where(
      inArray(
        careerDepartments.slug,
        SEED_DEPARTMENTS.map((d) => d.slug),
      ),
    );
  const deptId = new Map(departments.map((d) => [d.slug, d.id]));
  const [main] = await db.select({ id: sites.id }).from(sites).where(eq(sites.slug, 'exprovia-main'));

  const have = new Set(
    (
      await db
        .select({ slug: careerJobs.slug })
        .from(careerJobs)
        .where(
          inArray(
            careerJobs.slug,
            DEMO_JOBS.map((j) => j.slug),
          ),
        )
    ).map((r) => r.slug),
  );
  let added = 0;
  for (const j of DEMO_JOBS.filter((x) => !have.has(x.slug))) {
    await db.transaction(async (tx) => {
      const [job] = await tx
        .insert(careerJobs)
        .values({
          slug: j.slug,
          title: j.title,
          departmentId: deptId.get(j.department)!,
          summary: j.summary,
          location: j.location,
          workplace: j.workplace,
          employment: j.employment,
          level: j.level,
          experience: j.experience,
          salary: j.salary,
          baseSalaryCurrency: j.base?.currency ?? null,
          baseSalaryMin: j.base?.min ?? null,
          baseSalaryMax: j.base?.max ?? null,
          baseSalaryUnit: j.base?.unit ?? null,
          jobCity: j.city ?? null,
          jobRegion: j.city ? 'TX' : null,
          jobCountry: j.city ? 'US' : null,
          postedAt: day(-j.postedDaysAgo),
          closesAt: j.closesInDays == null ? null : day(j.closesInDays),
          urgent: j.urgent ?? false,
          status: 'published',
          publishedAt: new Date(),
        })
        .returning({ id: careerJobs.id });
      const id = job!.id;
      await replaceJobLines(tx, id, 'about', DEMO_LINES.about);
      await replaceJobLines(tx, id, 'responsibilities', DEMO_LINES.responsibilities);
      await replaceJobLines(tx, id, 'requirements', DEMO_LINES.requirements);
      await replaceJobLines(tx, id, 'nice-to-have', DEMO_LINES.niceToHave);
      await replaceJobLines(tx, id, 'skills', j.skills);
      if (j.workplace === 'remote')
        await replaceJobLines(tx, id, 'remote-countries', ['US', 'CA', 'GB', 'BD']);
      if (j.questions) await replaceQuestions(tx, { jobId: id }, j.questions);
      if (main) await tx.insert(careerJobSites).values({ jobId: id, siteId: main.id });
    });
    added++;
  }
  const page = main ? await seedCareerPage(main.id) : false;
  return { departments: departments.length, jobs: added, page };
}

if (isMain(import.meta.url)) {
  if (process.env.NODE_ENV === 'production') throw new Error('Do not run the demo seed in production');
  console.log('✅ Careers seed done', await seedCareers());
  await queryClient.end();
}
