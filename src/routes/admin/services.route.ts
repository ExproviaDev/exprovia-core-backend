import { Hono } from 'hono';
import { and, count, eq, ilike, inArray, max, or, sql } from 'drizzle-orm';
import { db } from '../../config/db';
import {
  contentSiteMappings,
  locationPages,
  serviceCards,
  serviceCategories,
  serviceChatMessages,
  serviceChatScenarios,
  serviceExtraItems,
  serviceExtraSections,
  serviceFacts,
  serviceFaqs,
  serviceIntegrationGroups,
  serviceIntegrations,
  servicePlans,
  serviceProblems,
  serviceProcessSteps,
  serviceSections,
  serviceStages,
  services,
  type SectionKey,
} from '../../db/schema';
import { AppError, badRequest, notFound } from '../../lib/errors';
import { validate } from '../../lib/validate';
import { likePattern, offsetOf, pageMeta } from '../../lib/pagination';
import { requireRole } from '../../middlewares/rbac';
import { idParam } from '../../validators/common.validator';
import {
  cardParam,
  cardsSchema,
  chatScenariosSchema,
  createServiceSchema,
  extraSectionsSchema,
  factsSchema,
  faqsSchema,
  integrationsSchema,
  plansSchema,
  problemsSchema,
  processStepsSchema,
  sectionParam,
  sectionSchema,
  serviceListQuery,
  serviceSort,
  stagesSchema,
  updateServiceSchema,
  siteIdsSchema,
} from '../../validators/service.validator';
import { deleteMappings } from '../../services/entity.service';
import { mappedSiteIds, setSites } from '../../services/siteAccess.service';
import { Revalidation, type RevalTarget } from '../../services/revalidation.service';
import {
  buildServicePage,
  hasSectionContent,
  loadService,
  type FullService,
} from '../../services/servicePage.service';
import type { AppEnv } from '../../types';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const r = new Hono<AppEnv>();
r.use('*', requireRole('CONTENT_WRITER'));

// ───────── Helpers ─────────

async function statusOf(id: string) {
  const [row] = await db.select({ status: services.status }).from(services).where(eq(services.id, id));
  if (!row) throw notFound('Service');
  return row.status;
}

/**
 * Save one tab: check the service exists, run the change in a transaction, touch updatedAt
 * (the website's sitemap uses it), then refresh the websites if the service is live.
 */
async function saveTab(id: string, reason: string, change: (tx: Tx) => Promise<void>) {
  const status = await statusOf(id);
  await db.transaction(async (tx) => {
    await change(tx);
    await tx.update(services).set({ updatedAt: new Date() }).where(eq(services.id, id));
  });
  if (status === 'published') Revalidation.dispatch(await Revalidation.collect('SERVICE', id), reason);
}

/** The city pages of a service, as revalidation work: the sites that show them, and their tags */
async function cityPagesTarget(serviceId: string): Promise<RevalTarget> {
  const pages = await db
    .select({ id: locationPages.id, fullSlug: locationPages.fullSlug })
    .from(locationPages)
    .where(eq(locationPages.serviceId, serviceId));
  if (!pages.length) return { siteIds: [], tags: [] };
  const mapped = await db
    .selectDistinct({ siteId: contentSiteMappings.siteId })
    .from(contentSiteMappings)
    .where(
      and(
        eq(contentSiteMappings.entityType, 'LOCATION'),
        inArray(
          contentSiteMappings.entityId,
          pages.map((p) => p.id),
        ),
      ),
    );
  return {
    siteIds: mapped.map((m) => m.siteId),
    tags: ['locations', ...pages.map((p) => `location:${p.fullSlug}`)],
  };
}

/** The editor's view of a service: the row, and every tab in the same shape its PUT takes */
function toEditor(s: FullService) {
  const section = (key: SectionKey) => {
    const row = s.sections.find((x) => x.sectionKey === key);
    return {
      enabled: row?.enabled ?? true,
      eyebrow: row?.eyebrow ?? null,
      heading: row?.heading ?? null,
      intro: row?.intro ?? null,
      navLabel: row?.navLabel ?? null,
      note: row?.note ?? null,
      labels: row?.labelBefore && row.labelAfter ? { before: row.labelBefore, after: row.labelAfter } : null,
      custom:
        row?.customHeading && row.customLinkLabel && row.customLinkHref
          ? {
              heading: row.customHeading,
              description: row.customDescription,
              link: { label: row.customLinkLabel, href: row.customLinkHref },
            }
          : null,
    };
  };
  const cards = (key: 'use_cases' | 'features' | 'trust') =>
    s.cards
      .filter((c) => c.section === key)
      .map((c) => ({ icon: c.icon, title: c.title, description: c.description, examples: c.examples }));
  const link = (label: string | null, href: string | null) => (label && href ? { label, href } : null);
  const {
    sections: _s,
    facts,
    problems,
    cards: _c,
    stages,
    integrationGroups,
    processSteps,
    plans,
    faqs,
    chatScenarios,
    extraSections,
    proofCaseStudy: _pcs,
    ...row
  } = s;
  return {
    ...row,
    sections: {
      problems: section('problems'),
      use_cases: section('use_cases'),
      features: section('features'),
      architecture: section('architecture'),
      integrations: section('integrations'),
      process: section('process'),
      engagements: section('engagements'),
      trust: section('trust'),
      faq: section('faq'),
    },
    facts: facts.map((f) => ({ value: f.value, label: f.label })),
    problems: problems.map((p) => ({ before: p.beforeText, after: p.afterText })),
    cards: { use_cases: cards('use_cases'), features: cards('features'), trust: cards('trust') },
    stages: stages.map((st) => ({ label: st.label, title: st.title, items: st.items })),
    integrations: integrationGroups.map((g) => ({
      title: g.title,
      icon: g.icon,
      description: g.description,
      items: g.items.map((i) => ({ name: i.name, logo: i.logo, icon: i.icon })),
    })),
    processSteps: processSteps.map((p) => ({
      title: p.title,
      icon: p.icon,
      timing: p.timing,
      weeks: p.weekStart != null && p.weekEnd != null ? [p.weekStart, p.weekEnd] : null,
      description: p.description,
      deliverables: p.deliverables,
    })),
    plans: plans.map((p) => ({
      name: p.name,
      badge: p.badge,
      price: p.price,
      timing: p.timing,
      description: p.description,
      includes: p.includes,
      cta: link(p.ctaLabel, p.ctaHref),
      featured: p.featured,
    })),
    faqs: faqs.map((f) => ({ question: f.question, answer: f.answer })),
    chatScenarios: chatScenarios.map((sc) => ({
      id: sc.code,
      label: sc.label,
      outcome: sc.outcome,
      messages: sc.messages.map((m) => ({
        from: m.sender,
        text: m.text,
        chips: m.chips,
        card:
          m.cardLabel && m.cardTitle && m.cardMeta
            ? { label: m.cardLabel, title: m.cardTitle, meta: m.cardMeta }
            : null,
      })),
    })),
    extraSections: extraSections.map((x) => ({
      id: x.anchorId,
      type: x.type,
      after: x.afterSection,
      background: x.background,
      eyebrow: x.eyebrow,
      heading: x.heading,
      intro: x.intro,
      navLabel: x.navLabel,
      labels: x.labelBefore && x.labelAfter ? { before: x.labelBefore, after: x.labelAfter } : null,
      link: link(x.linkLabel, x.linkHref),
      items: x.items.map((i) => {
        switch (x.type) {
          case 'cards':
            return { icon: i.icon, title: i.title, description: i.description, tags: i.tags };
          case 'stats':
            return { value: i.value, label: i.label };
          case 'comparison':
            return { before: i.beforeText, after: i.afterText };
          default:
            return i.text;
        }
      }),
    })),
  };
}

// ───────── List, detail, create, update, delete ─────────

// GET /admin/services?page=1&limit=20&q=cloud&categoryId=&status=published&sortBy=title&sortOrder=asc
r.get('/', validate('query', serviceListQuery), async (c) => {
  const { page, limit, q, categoryId, status, sortBy, sortOrder } = c.req.valid('query');
  const where = and(
    q ? or(ilike(services.title, likePattern(q)), ilike(services.slug, likePattern(q))) : undefined,
    categoryId ? eq(services.categoryId, categoryId) : undefined,
    status ? eq(services.status, status) : undefined,
  );
  const [rows, totalRes] = await Promise.all([
    db
      .select({
        id: services.id,
        slug: services.slug,
        title: services.title,
        iconName: services.iconName,
        shortDescription: services.shortDescription,
        status: services.status,
        pagePublished: services.pagePublished,
        categoryId: services.categoryId,
        categoryName: serviceCategories.name,
        updatedAt: services.updatedAt,
      })
      .from(services)
      .innerJoin(serviceCategories, eq(serviceCategories.id, services.categoryId))
      .where(where)
      .orderBy(...serviceSort.orderBy(sortBy, sortOrder, services.id))
      .limit(limit)
      .offset(offsetOf(page, limit)),
    db.select({ total: count() }).from(services).where(where),
  ]);
  return c.json({ success: true, data: rows, meta: pageMeta(page, limit, totalRes[0]?.total ?? 0) });
});

// DETAIL: the row and every tab, ready for the form
r.get('/:id', validate('param', idParam), async (c) => {
  const full = await loadService(c.req.valid('param').id);
  if (!full) throw notFound('Service');
  return c.json({ success: true, data: toEditor(full) });
});

// PREVIEW: the page exactly as the website would get it (draft or not)
r.get('/:id/preview', validate('param', idParam), async (c) => {
  const full = await loadService(c.req.valid('param').id);
  if (!full) throw notFound('Service');
  return c.json({ success: true, data: buildServicePage(full) });
});

// CREATE: a draft. Hero, SEO and CTA start from the title and card text; edit them in their tabs.
// Not mapped to any site yet, so nothing to revalidate.
r.post('/', validate('json', createServiceSchema), async (c) => {
  const body = c.req.valid('json');
  const [last] = await db
    .select({ v: max(services.categoryPosition) })
    .from(services)
    .where(eq(services.categoryId, body.categoryId));
  const [row] = await db
    .insert(services)
    .values({
      ...body,
      categoryPosition: body.categoryPosition ?? (last?.v ?? -1) + 1,
      metaTitle: body.metaTitle ?? body.title,
      metaDescription: body.metaDescription ?? body.shortDescription.slice(0, 320),
      ctaLabel: body.ctaLabel ?? 'Book a free consultation',
      ctaHref: body.ctaHref ?? '/#contact',
      heroHeading: body.heroHeading ?? body.title,
      heroIntro: body.heroIntro ?? body.shortDescription,
      status: 'draft',
    })
    .returning();
  return c.json({ success: true, data: row }, 201);
});

// UPDATE the main fields (card, SEO, CTA, hero, proof)
r.patch('/:id', validate('param', idParam), validate('json', updateServiceSchema), async (c) => {
  const { id } = c.req.valid('param');
  const body = c.req.valid('json');
  const [current] = await db
    .select({ slug: services.slug, status: services.status })
    .from(services)
    .where(eq(services.id, id));
  if (!current) throw notFound('Service');
  const renamed = body.slug !== undefined && body.slug !== current.slug;

  const before = await Revalidation.collect('SERVICE', id);
  const pagesBefore = renamed ? await cityPagesTarget(id) : undefined;
  // One transaction: the city pages' fullSlug is "<service slug>-<city slug>", so a new service slug
  // renames them too. If a new fullSlug is already taken (23505 → 409), nothing changes.
  const row = await db.transaction(async (tx) => {
    const [updated] = await tx.update(services).set(body).where(eq(services.id, id)).returning();
    if (updated && renamed) {
      await tx
        .update(locationPages)
        .set({ fullSlug: sql`${updated.slug} || '-' || ${locationPages.citySlug}` })
        .where(eq(locationPages.serviceId, id));
    }
    return updated;
  });
  if (!row) throw notFound('Service');

  // a draft is not on any website: only a live service needs a refresh
  if (current.status === 'published' || row.status === 'published') {
    const after = await Revalidation.collect('SERVICE', id);
    Revalidation.dispatch(Revalidation.merge(before, after), 'service.update');
  }
  // the city pages are live whatever the service's status: old and new page tags
  if (pagesBefore)
    Revalidation.dispatch(Revalidation.merge(pagesBefore, await cityPagesTarget(id)), 'service.update');
  return c.json({ success: true, data: row });
});

// DELETE: the service, its city pages, every list (cascade) and every mapping
r.delete('/:id', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  // collect before deleting: its city pages go too, so the sites that showed them must refresh as well
  const locs = await db
    .select({ id: locationPages.id })
    .from(locationPages)
    .where(eq(locationPages.serviceId, id));
  const target = Revalidation.merge(
    await Revalidation.collect('SERVICE', id),
    ...(await Promise.all(locs.map((l) => Revalidation.collect('LOCATION', l.id)))),
  );
  const deleted = await db.transaction(async (tx) => {
    await deleteMappings(
      tx,
      'LOCATION',
      locs.map((l) => l.id),
    );
    await deleteMappings(tx, 'SERVICE', [id]);
    const [row] = await tx.delete(services).where(eq(services.id, id)).returning({ id: services.id });
    return row;
  });
  if (!deleted) throw notFound('Service');
  Revalidation.dispatch(target, 'service.delete');
  return c.json({ success: true, data: { deleted: true } });
});

// ───────── Websites ─────────

// GET /admin/services/:id/sites — the sites it is mapped to, and the sites its main service is limited to ([] = all)
r.get('/:id/sites', validate('param', idParam), async (c) => {
  const [row] = await db
    .select({
      siteIds: mappedSiteIds('SERVICE', services.id),
      categorySiteIds: mappedSiteIds('SERVICE_CATEGORY', services.categoryId),
    })
    .from(services)
    .where(eq(services.id, c.req.valid('param').id));
  if (!row) throw notFound('Service');
  return c.json({ success: true, data: row });
});

// PUT /admin/services/:id/sites { siteIds } — the sites that show it (same rows as Mappings). [] = no site.
r.put('/:id/sites', validate('param', idParam), validate('json', siteIdsSchema), async (c) => {
  const { id } = c.req.valid('param');
  const [svc] = await db.select({ slug: services.slug }).from(services).where(eq(services.id, id));
  if (!svc) throw notFound('Service');
  const { before, after } = await setSites('SERVICE', id, c.req.valid('json').siteIds);
  const target = await Revalidation.collect('SERVICE', id);
  Revalidation.dispatch(Revalidation.merge(target, { siteIds: before, tags: [] }), 'service.sites');
  return c.json({ success: true, data: { siteIds: after } });
});

// ───────── Publish ─────────
// status = published → the card shows on the website.
// pagePublished = true → the detail page /services/<slug> exists too.

async function setStatus(id: string, status: 'draft' | 'published', reason: string) {
  const before = await Revalidation.collect('SERVICE', id);
  const [row] = await db
    .update(services)
    .set(
      status === 'published'
        ? { status, publishedAt: sql`coalesce(${services.publishedAt}, now())` }
        : { status },
    )
    .where(eq(services.id, id))
    .returning();
  if (!row) throw notFound('Service');
  Revalidation.dispatch(before, reason);
  return row;
}

r.post('/:id/publish', validate('param', idParam), async (c) => {
  const row = await setStatus(c.req.valid('param').id, 'published', 'service.publish');
  return c.json({ success: true, data: row });
});

r.post('/:id/unpublish', validate('param', idParam), async (c) => {
  const row = await setStatus(c.req.valid('param').id, 'draft', 'service.unpublish');
  return c.json({ success: true, data: row });
});

// The detail page needs the hero (always filled) and at least one section with content
r.post('/:id/page/publish', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const full = await loadService(id);
  if (!full) throw notFound('Service');
  if (!hasSectionContent(buildServicePage(full)))
    throw new AppError(
      422,
      'PAGE_EMPTY',
      'Fill at least one section (a heading and at least one item) before publishing the page',
    );
  const [row] = await db.update(services).set({ pagePublished: true }).where(eq(services.id, id)).returning();
  if (row?.status === 'published')
    Revalidation.dispatch(await Revalidation.collect('SERVICE', id), 'service.page-publish');
  return c.json({ success: true, data: row });
});

r.post('/:id/page/unpublish', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const [row] = await db
    .update(services)
    .set({ pagePublished: false })
    .where(eq(services.id, id))
    .returning();
  if (!row) throw notFound('Service');
  if (row.status === 'published')
    Revalidation.dispatch(await Revalidation.collect('SERVICE', id), 'service.page-unpublish');
  return c.json({ success: true, data: row });
});

// ───────── Tabs ─────────

// PUT /admin/services/:id/sections/:key — one section's heading and on/off (the whole row)
const NOTE_SECTIONS: SectionKey[] = ['architecture', 'integrations', 'engagements'];
r.put('/:id/sections/:key', validate('param', sectionParam), validate('json', sectionSchema), async (c) => {
  const { id, key } = c.req.valid('param');
  const b = c.req.valid('json');
  if (b.labels && key !== 'problems') throw badRequest('Column labels are only for the problems section');
  if (b.custom && key !== 'integrations')
    throw badRequest('"Don\'t see your tool?" is only for integrations');
  if (b.note && !NOTE_SECTIONS.includes(key))
    throw badRequest('A note is only for architecture, integrations and engagements');
  const values = {
    enabled: b.enabled,
    eyebrow: b.eyebrow ?? null,
    heading: b.heading ?? null,
    intro: b.intro ?? null,
    navLabel: b.navLabel ?? null,
    note: b.note ?? null,
    labelBefore: b.labels?.before ?? null,
    labelAfter: b.labels?.after ?? null,
    customHeading: b.custom?.heading ?? null,
    customDescription: b.custom?.description ?? null,
    customLinkLabel: b.custom?.link.label ?? null,
    customLinkHref: b.custom?.link.href ?? null,
  };
  await saveTab(id, `service.section.${key}`, async (tx) => {
    await tx
      .insert(serviceSections)
      .values({ serviceId: id, sectionKey: key, ...values })
      .onConflictDoUpdate({ target: [serviceSections.serviceId, serviceSections.sectionKey], set: values });
  });
  return c.json({ success: true, data: { saved: true } });
});

// The list tabs: the whole list each time. Old rows go, the new ones get position = their index.

r.put('/:id/facts', validate('param', idParam), validate('json', factsSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { items } = c.req.valid('json');
  await saveTab(id, 'service.facts', async (tx) => {
    await tx.delete(serviceFacts).where(eq(serviceFacts.serviceId, id));
    if (items.length)
      await tx.insert(serviceFacts).values(items.map((f, position) => ({ serviceId: id, position, ...f })));
  });
  return c.json({ success: true, data: { saved: items.length } });
});

r.put('/:id/problems', validate('param', idParam), validate('json', problemsSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { items } = c.req.valid('json');
  await saveTab(id, 'service.problems', async (tx) => {
    await tx.delete(serviceProblems).where(eq(serviceProblems.serviceId, id));
    if (items.length)
      await tx
        .insert(serviceProblems)
        .values(
          items.map((p, position) => ({ serviceId: id, position, beforeText: p.before, afterText: p.after })),
        );
  });
  return c.json({ success: true, data: { saved: items.length } });
});

r.put('/:id/cards/:section', validate('param', cardParam), validate('json', cardsSchema), async (c) => {
  const { id, section } = c.req.valid('param');
  const { items } = c.req.valid('json');
  if (section !== 'use_cases' && items.some((i) => i.examples.length))
    throw badRequest('Examples are only for use cases');
  await saveTab(id, `service.cards.${section}`, async (tx) => {
    await tx
      .delete(serviceCards)
      .where(and(eq(serviceCards.serviceId, id), eq(serviceCards.section, section)));
    if (items.length)
      await tx
        .insert(serviceCards)
        .values(items.map((card, position) => ({ serviceId: id, section, position, ...card })));
  });
  return c.json({ success: true, data: { saved: items.length } });
});

r.put('/:id/stages', validate('param', idParam), validate('json', stagesSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { items } = c.req.valid('json');
  await saveTab(id, 'service.stages', async (tx) => {
    await tx.delete(serviceStages).where(eq(serviceStages.serviceId, id));
    if (items.length)
      await tx
        .insert(serviceStages)
        .values(items.map((st, position) => ({ serviceId: id, position, ...st })));
  });
  return c.json({ success: true, data: { saved: items.length } });
});

// groups and their items together
r.put('/:id/integrations', validate('param', idParam), validate('json', integrationsSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { items } = c.req.valid('json');
  await saveTab(id, 'service.integrations', async (tx) => {
    await tx.delete(serviceIntegrationGroups).where(eq(serviceIntegrationGroups.serviceId, id)); // items cascade
    if (!items.length) return;
    const groups = await tx
      .insert(serviceIntegrationGroups)
      .values(
        items.map((g, position) => ({
          serviceId: id,
          position,
          title: g.title,
          icon: g.icon,
          description: g.description ?? null,
        })),
      )
      .returning({ id: serviceIntegrationGroups.id, position: serviceIntegrationGroups.position });
    const rows = groups.flatMap((g) =>
      items[g.position]!.items.map((i, position) => ({
        groupId: g.id,
        position,
        name: i.name,
        logo: i.logo ?? null,
        icon: i.icon ?? null,
      })),
    );
    if (rows.length) await tx.insert(serviceIntegrations).values(rows);
  });
  return c.json({ success: true, data: { saved: items.length } });
});

r.put('/:id/process-steps', validate('param', idParam), validate('json', processStepsSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { items } = c.req.valid('json');
  await saveTab(id, 'service.process', async (tx) => {
    await tx.delete(serviceProcessSteps).where(eq(serviceProcessSteps.serviceId, id));
    if (items.length)
      await tx.insert(serviceProcessSteps).values(
        items.map(({ weeks, ...p }, position) => ({
          serviceId: id,
          position,
          ...p,
          weekStart: weeks?.[0] ?? null,
          weekEnd: weeks?.[1] ?? null,
        })),
      );
  });
  return c.json({ success: true, data: { saved: items.length } });
});

r.put('/:id/plans', validate('param', idParam), validate('json', plansSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { items } = c.req.valid('json');
  await saveTab(id, 'service.plans', async (tx) => {
    await tx.delete(servicePlans).where(eq(servicePlans.serviceId, id));
    if (items.length)
      await tx.insert(servicePlans).values(
        items.map(({ cta, ...p }, position) => ({
          serviceId: id,
          position,
          ...p,
          badge: p.badge ?? null,
          timing: p.timing ?? null,
          description: p.description ?? null,
          ctaLabel: cta?.label ?? null,
          ctaHref: cta?.href ?? null,
        })),
      );
  });
  return c.json({ success: true, data: { saved: items.length } });
});

r.put('/:id/faqs', validate('param', idParam), validate('json', faqsSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { items } = c.req.valid('json');
  await saveTab(id, 'service.faqs', async (tx) => {
    await tx.delete(serviceFaqs).where(eq(serviceFaqs.serviceId, id));
    if (items.length)
      await tx.insert(serviceFaqs).values(items.map((f, position) => ({ serviceId: id, position, ...f })));
  });
  return c.json({ success: true, data: { saved: items.length } });
});

// scenarios and their messages together
r.put('/:id/chat-scenarios', validate('param', idParam), validate('json', chatScenariosSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { items } = c.req.valid('json');
  await saveTab(id, 'service.chat', async (tx) => {
    await tx.delete(serviceChatScenarios).where(eq(serviceChatScenarios.serviceId, id)); // messages cascade
    if (!items.length) return;
    const scenarios = await tx
      .insert(serviceChatScenarios)
      .values(
        items.map((sc, position) => ({
          serviceId: id,
          position,
          code: sc.id,
          label: sc.label,
          outcome: sc.outcome,
        })),
      )
      .returning({ id: serviceChatScenarios.id, position: serviceChatScenarios.position });
    const rows = scenarios.flatMap((sc) =>
      items[sc.position]!.messages.map((m, position) => ({
        scenarioId: sc.id,
        position,
        sender: m.from,
        text: m.text,
        chips: m.chips,
        cardLabel: m.card?.label ?? null,
        cardTitle: m.card?.title ?? null,
        cardMeta: m.card?.meta ?? null,
      })),
    );
    if (rows.length) await tx.insert(serviceChatMessages).values(rows);
  });
  return c.json({ success: true, data: { saved: items.length } });
});

// extra sections and their items together; each type keeps only the item fields it uses
r.put('/:id/extra-sections', validate('param', idParam), validate('json', extraSectionsSchema), async (c) => {
  const { id } = c.req.valid('param');
  const { items } = c.req.valid('json');
  await saveTab(id, 'service.extra-sections', async (tx) => {
    await tx.delete(serviceExtraSections).where(eq(serviceExtraSections.serviceId, id)); // items cascade
    if (!items.length) return;
    const blocks = await tx
      .insert(serviceExtraSections)
      .values(
        items.map((x, position) => ({
          serviceId: id,
          position,
          anchorId: x.id,
          type: x.type,
          afterSection: x.after,
          background: x.background,
          eyebrow: x.eyebrow ?? null,
          heading: x.heading,
          intro: x.intro ?? null,
          navLabel: x.navLabel ?? null,
          labelBefore: x.type === 'comparison' ? (x.labels?.before ?? null) : null,
          labelAfter: x.type === 'comparison' ? (x.labels?.after ?? null) : null,
          linkLabel: x.type === 'cta' ? x.link.label : null,
          linkHref: x.type === 'cta' ? x.link.href : null,
        })),
      )
      .returning({ id: serviceExtraSections.id, position: serviceExtraSections.position });
    const rows = blocks.flatMap((b): (typeof serviceExtraItems.$inferInsert)[] => {
      const x = items[b.position]!;
      const base = { extraSectionId: b.id };
      switch (x.type) {
        case 'cards':
          return x.items.map((i, position) => ({
            ...base,
            position,
            icon: i.icon ?? null,
            title: i.title,
            description: i.description,
            tags: i.tags,
          }));
        case 'stats':
          return x.items.map((i, position) => ({ ...base, position, value: i.value, label: i.label }));
        case 'comparison':
          return x.items.map((i, position) => ({
            ...base,
            position,
            beforeText: i.before,
            afterText: i.after,
          }));
        default: // checklist, text, cta
          return x.items.map((text, position) => ({ ...base, position, text }));
      }
    });
    if (rows.length) await tx.insert(serviceExtraItems).values(rows);
  });
  return c.json({ success: true, data: { saved: items.length } });
});

export default r;
