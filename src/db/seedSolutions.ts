import { inArray } from 'drizzle-orm';
import { db } from '../config/db';
import {
  contentSiteMappings,
  services,
  solutionCapabilities,
  solutionChallenges,
  solutionDefaultProcess,
  solutionDefaultProcessSteps,
  solutionFaqs,
  solutionGroups,
  solutionRelated,
  solutionSections,
  solutionServices,
  solutionStats,
  solutions,
  TONE_HEX,
} from './schema';
import { SEED_DEFAULT_PROCESS, SEED_SOLUTION_GROUPS, SEED_SOLUTIONS } from './seedSolutions.data';

/**
 * The solution groups and pages from the website mock, published and mapped on every site.
 * Safe to run again: rows that exist are left as they are (admin edits stay); only missing
 * rows, links and mappings are added. Returns the mock's service slugs that are not in the
 * services table (they are left out; no service is created here).
 */
/** The groups the website's home page shows (its Industries and Goals sections) */
const HOME_GROUPS = new Set(['industry', 'goal']);

export async function seedSolutions(siteIds: string[]) {
  // groups, in menu order
  await db
    .insert(solutionGroups)
    .values(
      SEED_SOLUTION_GROUPS.map(({ id, tone, ...g }, position) => ({
        ...g,
        color: TONE_HEX[tone],
        slug: id,
        position,
        status: 'published' as const,
      })),
    )
    .onConflictDoNothing();
  const groupRows = await db
    .select({ id: solutionGroups.id, slug: solutionGroups.slug, position: solutionGroups.position })
    .from(solutionGroups);
  const groupId = new Map(groupRows.map((g) => [g.slug, g.id]));

  // the shared delivery process (one row), steps only when there are none yet
  await db
    .insert(solutionDefaultProcess)
    .values({
      id: 1,
      eyebrow: SEED_DEFAULT_PROCESS.eyebrow,
      heading: SEED_DEFAULT_PROCESS.heading,
      intro: SEED_DEFAULT_PROCESS.intro,
    })
    .onConflictDoNothing();
  const [hasSteps] = await db
    .select({ id: solutionDefaultProcessSteps.id })
    .from(solutionDefaultProcessSteps)
    .limit(1);
  if (!hasSteps)
    await db
      .insert(solutionDefaultProcessSteps)
      .values(SEED_DEFAULT_PROCESS.steps.map((s, position) => ({ position, ...s })));

  // pages: the main row; its lists only when the page is new
  const groupCount = new Map<string, number>();
  const now = new Date();
  for (const p of SEED_SOLUTIONS) {
    const gid = groupId.get(p.group);
    if (!gid) throw new Error(`seed: group ${p.group} missing`);
    const groupPosition = groupCount.get(p.group) ?? 0;
    groupCount.set(p.group, groupPosition + 1);
    const [row] = await db
      .insert(solutions)
      .values({
        slug: p.slug,
        groupId: gid,
        groupPosition,
        name: p.name,
        summary: p.summary,
        color: p.tone ? TONE_HEX[p.tone] : null,
        status: 'published',
        publishedAt: now,
        heroEyebrow: p.hero.eyebrow ?? null,
        heroHeading: p.hero.heading,
        heroIntro: p.hero.intro,
        heroHighlights: p.hero.highlights ?? [],
        useDefaultProcess: true,
        resultsNote: p.results?.note ?? null,
        ctaHeading: p.cta.heading,
        ctaText: p.cta.text,
        ctaLabel: p.cta.primary?.label ?? null,
        ctaHref: p.cta.primary?.href ?? null,
        ctaHighlights: p.cta.highlights ?? [],
      })
      .onConflictDoNothing()
      .returning({ id: solutions.id });
    if (!row) continue;
    const solutionId = row.id;
    const stats = [
      ...(p.hero.stats ?? []).map((s, position) => ({ solutionId, block: 'hero' as const, position, ...s })),
      ...(p.results?.items ?? []).map((s, position) => ({
        solutionId,
        block: 'results' as const,
        position,
        ...s,
      })),
    ];
    if (stats.length) await db.insert(solutionStats).values(stats);
    const challenges = p.challenges?.items ?? [];
    if (challenges.length)
      await db
        .insert(solutionChallenges)
        .values(challenges.map((c, position) => ({ solutionId, position, ...c })));
    const capabilities = p.capabilities?.items ?? [];
    if (capabilities.length)
      await db.insert(solutionCapabilities).values(
        capabilities.map((c, position) => ({
          solutionId,
          position,
          title: c.title,
          description: c.description,
        })),
      );
    const faqs = p.faqs?.items ?? [];
    if (faqs.length)
      await db.insert(solutionFaqs).values(faqs.map((f, position) => ({ solutionId, position, ...f })));
    if (p.results?.heading)
      await db
        .insert(solutionSections)
        .values({ solutionId, sectionKey: 'results', heading: p.results.heading });
  }

  const solutionRows = await db.select({ id: solutions.id, slug: solutions.slug }).from(solutions);
  const solutionId = new Map(solutionRows.map((s) => [s.slug, s.id]));

  // "Services involved": matched by slug. Re-added on every run (the services table may have been
  // emptied and filled again); a slug with no service is reported, not created.
  const wanted = [...new Set(SEED_SOLUTIONS.flatMap((p) => p.serviceIds ?? []))];
  const found = wanted.length
    ? await db
        .select({ id: services.id, slug: services.slug })
        .from(services)
        .where(inArray(services.slug, wanted))
    : [];
  const serviceId = new Map(found.map((s) => [s.slug, s.id]));
  const links = SEED_SOLUTIONS.flatMap((p) =>
    (p.serviceIds ?? [])
      .filter((slug) => serviceId.has(slug))
      .map((slug, position) => ({
        solutionId: solutionId.get(p.slug)!,
        serviceId: serviceId.get(slug)!,
        position,
      })),
  );
  if (links.length) await db.insert(solutionServices).values(links).onConflictDoNothing();

  const related = SEED_SOLUTIONS.flatMap((p) =>
    (p.related ?? [])
      .filter((slug) => solutionId.has(slug) && slug !== p.slug)
      .slice(0, 3)
      .map((slug, position) => ({
        solutionId: solutionId.get(p.slug)!,
        relatedId: solutionId.get(slug)!,
        position,
      })),
  );
  if (related.length) await db.insert(solutionRelated).values(related).onConflictDoNothing();

  // on every website: groups in menu order, pages featured as in the mock
  const featured = new Set(SEED_SOLUTIONS.filter((p) => p.featured).map((p) => p.slug));
  const maps = siteIds.flatMap((siteId) => [
    ...groupRows
      .filter((g) => SEED_SOLUTION_GROUPS.some((s) => s.id === g.slug))
      .map((g) => ({
        siteId,
        entityType: 'SOLUTION_GROUP' as const,
        entityId: g.id,
        displayOrder: g.position + 1,
        isFeatured: HOME_GROUPS.has(g.slug),
      })),
    ...SEED_SOLUTIONS.filter((p) => solutionId.has(p.slug)).map((p, i) => ({
      siteId,
      entityType: 'SOLUTION' as const,
      entityId: solutionId.get(p.slug)!,
      displayOrder: i + 1,
      isFeatured: featured.has(p.slug),
    })),
  ]);
  if (maps.length) await db.insert(contentSiteMappings).values(maps).onConflictDoNothing();

  return {
    groups: SEED_SOLUTION_GROUPS.length,
    solutions: SEED_SOLUTIONS.length,
    missingServiceSlugs: wanted.filter((slug) => !serviceId.has(slug)).sort(),
  };
}
