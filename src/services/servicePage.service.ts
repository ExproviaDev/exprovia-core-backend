import { and, eq } from 'drizzle-orm';
import { db } from '../config/db';
import { contentSiteMappings, services, type SectionKey } from '../db/schema';

/*
 * Joins a service's tables into the shape of the website's servicePage.schema.ts.
 * Rules (the same as the website's parser, so nothing it would drop is sent):
 *   - an optional value that is empty (null, [] ) is left out
 *   - a section that is turned off, has no heading or has no items is left out
 *   - "after: trust" and "background: plain" are the website's defaults, so they are left out too
 */

/** One SQL query: the service and every list, each in its saved order */
export function loadService(id: string) {
  return db.query.services.findFirst({
    where: eq(services.id, id),
    with: {
      sections: true,
      facts: { orderBy: (t, { asc }) => asc(t.position) },
      problems: { orderBy: (t, { asc }) => asc(t.position) },
      cards: { orderBy: (t, { asc }) => asc(t.position) },
      stages: { orderBy: (t, { asc }) => asc(t.position) },
      integrationGroups: {
        orderBy: (t, { asc }) => asc(t.position),
        with: { items: { orderBy: (t, { asc }) => asc(t.position) } },
      },
      processSteps: { orderBy: (t, { asc }) => asc(t.position) },
      plans: { orderBy: (t, { asc }) => asc(t.position) },
      faqs: { orderBy: (t, { asc }) => asc(t.position) },
      chatScenarios: {
        orderBy: (t, { asc }) => asc(t.position),
        with: { messages: { orderBy: (t, { asc }) => asc(t.position) } },
      },
      extraSections: {
        orderBy: (t, { asc }) => asc(t.position),
        with: { items: { orderBy: (t, { asc }) => asc(t.position) } },
      },
      proofCaseStudy: {
        columns: { id: true, slug: true, headline: true, summary: true, status: true },
        with: { metrics: { orderBy: (t, { asc }) => asc(t.position), limit: 3 } },
      },
    },
  });
}
export type FullService = NonNullable<Awaited<ReturnType<typeof loadService>>>;

const u = <T>(v: T | null | undefined) => v ?? undefined;
const list = <T>(v: T[]) => (v.length ? v : undefined);
const link = (label: string | null, href: string | null) => (label && href ? { label, href } : undefined);

/**
 * The picture or video beside the hero copy. Both kinds always have their keys: the one not chosen is null.
 * The alt falls back to the hero heading. A picture is also sent as image { src, alt }, the shape the website
 * reads today.
 */
export function heroMedia(
  s: Pick<FullService, 'heroMediaType' | 'heroMediaUrl' | 'heroMediaAlt' | 'heroMediaPoster' | 'heroHeading'>,
) {
  const url = s.heroMediaUrl;
  const alt = s.heroMediaAlt?.trim() || s.heroHeading;
  const picture = s.heroMediaType === 'image' && url ? url : null;
  const video = s.heroMediaType === 'video' && url ? url : null;
  return {
    imageUrl: picture,
    imageAlt: picture ? alt : null,
    videoUrl: video,
    videoAlt: video ? alt : null,
    videoPoster: video ? s.heroMediaPoster : null,
    image: picture ? { src: picture, alt } : undefined,
  };
}

/** One extra section as the website gets it (the fields depend on its type) */
type ExtraOut = { id: string; type: string; heading: string; [field: string]: unknown };

/**
 * Can this website show the panel's case study? It must be published and mapped to the site
 * (no site: the admin preview, published is enough).
 */
export async function proofCaseStudyShown(s: FullService, siteId?: string) {
  const cs = s.proofCaseStudy;
  if (!cs || cs.status !== 'published') return false;
  if (!siteId) return true;
  const [m] = await db
    .select({ id: contentSiteMappings.id })
    .from(contentSiteMappings)
    .where(
      and(
        eq(contentSiteMappings.siteId, siteId),
        eq(contentSiteMappings.entityType, 'CASE_STUDY'),
        eq(contentSiteMappings.entityId, cs.id),
      ),
    )
    .limit(1);
  return !!m;
}

/**
 * The case study panel. Each part is what the admin wrote, or else it comes from the chosen case
 * study: "Case study", its headline, summary, first 3 metrics ("40% fewer tickets") and a link to it.
 * A chosen case study this website cannot show hides the panel (its text is about that case study).
 */
function proofPanel(s: FullService, caseStudyShown: boolean) {
  if (!s.proofEnabled) return undefined;
  const cs = s.proofCaseStudyId ? (caseStudyShown ? s.proofCaseStudy : null) : undefined;
  if (cs === null) return undefined;
  const points = s.proofPoints.length
    ? s.proofPoints
    : (cs?.metrics ?? []).map((m) => `${m.value} ${m.label}`);
  const heading = s.proofHeading ?? cs?.headline;
  const description = s.proofDescription ?? cs?.summary;
  const lnk =
    link(s.proofLinkLabel, s.proofLinkHref) ??
    (cs ? { label: 'Read the case study', href: `/case-studies/${cs.slug}` } : undefined);
  if (!heading || !description || !lnk) return undefined;
  return {
    eyebrow: u(s.proofEyebrow ?? (cs ? 'Case study' : null)),
    heading,
    description,
    points: list(points),
    link: lnk,
  };
}

export function buildServicePage(s: FullService, opts: { caseStudyShown?: boolean } = {}) {
  const rows = new Map(s.sections.map((r) => [r.sectionKey, r]));
  /** The heading block of a section, or undefined when it is off or has no heading */
  const head = (key: SectionKey, needsHeading = true) => {
    const r = rows.get(key);
    if (r && !r.enabled) return undefined;
    if (needsHeading && !r?.heading) return undefined;
    return {
      row: r,
      block: {
        eyebrow: u(r?.eyebrow),
        heading: u(r?.heading),
        intro: u(r?.intro),
        navLabel: u(r?.navLabel),
      },
    };
  };
  /** A section with its main list, or undefined when the list is empty */
  const section = <T extends object>(
    key: SectionKey,
    count: number,
    body: (h: NonNullable<ReturnType<typeof head>>) => T,
  ) => {
    const h = head(key, key !== 'faq');
    return h && count > 0 ? { ...h.block, ...body(h) } : undefined;
  };
  const cards = (key: 'use_cases' | 'features' | 'trust') => s.cards.filter((c) => c.section === key);
  const iconCards = (key: 'features' | 'trust') =>
    cards(key).map((c) => ({ icon: c.icon, title: c.title, description: c.description }));
  const useCases = cards('use_cases');
  const features = cards('features');
  const trust = cards('trust');

  return {
    slug: s.slug,
    name: s.title,
    title: s.metaTitle,
    description: s.metaDescription,
    cta: { label: s.ctaLabel, href: s.ctaHref },

    hero: {
      eyebrow: u(s.heroEyebrow),
      heading: s.heroHeading,
      intro: s.heroIntro,
      primary: link(s.heroPrimaryLabel, s.heroPrimaryHref),
      secondary: link(s.heroSecondaryLabel, s.heroSecondaryHref),
      highlights: list(s.heroHighlights),
      ...heroMedia(s),
    },
    facts: list(s.facts.map((f) => ({ value: f.value, label: f.label }))),

    problems: section('problems', s.problems.length, ({ row }) => ({
      labels:
        row?.labelBefore && row.labelAfter ? { before: row.labelBefore, after: row.labelAfter } : undefined,
      items: s.problems.map((p) => ({ before: p.beforeText, after: p.afterText })),
    })),
    useCases: section('use_cases', useCases.length, () => ({
      items: useCases.map((c) => ({
        icon: c.icon,
        title: c.title,
        description: c.description,
        examples: list(c.examples),
      })),
    })),
    features: section('features', features.length, () => ({ items: iconCards('features') })),
    architecture: section('architecture', s.stages.length, ({ row }) => ({
      stages: s.stages.map((st) => ({ label: st.label, title: st.title, items: list(st.items) })),
      note: u(row?.note),
    })),
    integrations: section('integrations', s.integrationGroups.length, ({ row }) => ({
      groups: s.integrationGroups.map((g) => ({
        title: g.title,
        icon: g.icon,
        description: u(g.description),
        items: list(g.items.map((i) => ({ name: i.name, logo: u(i.logo), icon: u(i.icon) }))),
      })),
      note: u(row?.note),
      custom:
        row?.customHeading && row.customLinkLabel && row.customLinkHref
          ? {
              heading: row.customHeading,
              description: u(row.customDescription),
              link: { label: row.customLinkLabel, href: row.customLinkHref },
            }
          : undefined,
    })),
    process: section('process', s.processSteps.length, () => ({
      steps: s.processSteps.map((p) => ({
        title: p.title,
        icon: p.icon,
        timing: p.timing,
        weeks:
          p.weekStart != null && p.weekEnd != null
            ? ([p.weekStart, p.weekEnd] as [number, number])
            : undefined,
        description: p.description,
        deliverables: list(p.deliverables),
      })),
    })),
    engagements: section('engagements', s.plans.length, ({ row }) => ({
      plans: s.plans.map((p) => ({
        name: p.name,
        badge: u(p.badge),
        price: p.price,
        timing: u(p.timing),
        description: u(p.description),
        includes: list(p.includes),
        cta: link(p.ctaLabel, p.ctaHref),
        featured: p.featured || undefined,
      })),
      note: u(row?.note),
    })),
    trust: section('trust', trust.length, () => ({ items: iconCards('trust') })),
    proof: proofPanel(s, opts.caseStudyShown ?? s.proofCaseStudy?.status === 'published'),
    faq: section('faq', s.faqs.length, () => ({
      items: s.faqs.map((f) => ({ question: f.question, answer: f.answer })),
    })),
    extraSections: list(
      s.extraSections.flatMap((x): ExtraOut[] => {
        // a cta panel may have no chips; every other block needs items
        if (x.type !== 'cta' && !x.items.length) return [];
        const base = {
          id: x.anchorId,
          type: x.type,
          after: x.afterSection === 'trust' ? undefined : x.afterSection,
          background: x.background === 'plain' ? undefined : x.background,
          eyebrow: u(x.eyebrow),
          heading: x.heading,
          intro: u(x.intro),
          navLabel: u(x.navLabel),
        };
        switch (x.type) {
          case 'cards':
            return [
              {
                ...base,
                items: x.items.map((i) => ({
                  icon: u(i.icon),
                  title: i.title ?? '',
                  description: i.description ?? '',
                  tags: list(i.tags),
                })),
              },
            ];
          case 'stats':
            return [{ ...base, items: x.items.map((i) => ({ value: i.value ?? '', label: i.label ?? '' })) }];
          case 'comparison':
            return [
              {
                ...base,
                labels:
                  x.labelBefore && x.labelAfter ? { before: x.labelBefore, after: x.labelAfter } : undefined,
                items: x.items.map((i) => ({ before: i.beforeText ?? '', after: i.afterText ?? '' })),
              },
            ];
          case 'cta': {
            const l = link(x.linkLabel, x.linkHref);
            return l ? [{ ...base, items: list(x.items.map((i) => i.text ?? '')), link: l }] : [];
          }
          default: // checklist, text
            return [{ ...base, items: x.items.map((i) => i.text ?? '') }];
        }
      }),
    ),
    chatScenarios: list(
      s.chatScenarios
        .filter((sc) => sc.messages.length > 0)
        .map((sc) => ({
          id: sc.code,
          label: sc.label,
          messages: sc.messages.map((m) => ({
            from: m.sender,
            text: m.text,
            chips: list(m.chips),
            card:
              m.cardLabel && m.cardTitle && m.cardMeta
                ? { label: m.cardLabel, title: m.cardTitle, meta: m.cardMeta }
                : undefined,
          })),
          outcome: sc.outcome,
        })),
    ),
  };
}
export type ServicePage = ReturnType<typeof buildServicePage>;

/** The built-in sections a page can show; publishing a page needs at least one of them */
const CONTENT_SECTIONS = [
  'problems',
  'useCases',
  'features',
  'architecture',
  'integrations',
  'process',
  'engagements',
  'trust',
  'faq',
] as const;
export const hasSectionContent = (p: ServicePage) =>
  CONTENT_SECTIONS.some((k) => p[k] !== undefined) || (p.extraSections?.length ?? 0) > 0;

/** JSON without the undefined keys (what the website receives) */
export const toJson = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
