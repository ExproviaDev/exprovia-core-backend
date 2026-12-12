import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../src/config/db';
import { contentSiteMappings, services, sites, solutionGroups, solutions, TONE_HEX } from '../src/db/schema';
import { Revalidation } from '../src/services/revalidation.service';
import { SEED_SOLUTIONS } from '../src/db/seedSolutions.data';
import { KEY_MAIN, KEY_P1, adminReq, loginAs, publicGet } from './helpers';

/*
 * The website's contract (exprovia-web-frontend, ashish: src/schemas/solutionPage.schema.ts),
 * with icon (a Lucide name) and the old iconUrl (Cloudinary SVG, used while icon is null). null and [] are "not provided".
 */
const blankToUndefined = (v: unknown) =>
  v === null || (typeof v === 'string' && v.trim() === '') ? undefined : v;
const optional = <T extends z.ZodType>(s: T) => z.preprocess(blankToUndefined, s.optional());
const list = <T extends z.ZodType>(item: T) => z.preprocess((v) => v ?? [], z.array(item));
const text = z.string().trim().min(1);
const slug = text.regex(/^[a-z][a-z0-9-]*$/);
const hrefSchema = z.string().regex(/^(#[A-Za-z][\w-]*|\/(?!\/)\S*|https:\/\/\S+)$/);
const icon = z
  .string()
  .regex(/^Lu[A-Z]\w*$/)
  .nullable();
const iconUrl = z.string().url().nullable();
const tone = z.enum(['p', 's', 't']);
const color = z.string().regex(/^#[0-9A-F]{6}$/);
const fact = z.object({ value: text, label: text });
const heading = { eyebrow: optional(text), heading: optional(text), intro: optional(text) };
const identity = {
  slug,
  name: text,
  group: slug,
  tone,
  color,
  icon,
  iconUrl,
  summary: text,
  featured: z.boolean(),
  updatedAt: z.iso.date(),
};
const groupSchema = z
  .object({
    id: slug,
    anchor: slug,
    label: text,
    title: text,
    intro: text,
    icon,
    iconUrl,
    tone,
    color,
    statLabel: optional(text),
    badge: optional(text),
    order: z.number().int(),
  })
  .strict();
const summarySchema = z.object(identity).strict();
const pageSchema = z
  .object({
    ...identity,
    seo: z.object({ title: optional(text), description: optional(text) }).strict(),
    hero: z
      .object({
        eyebrow: optional(text),
        heading: text,
        intro: text,
        highlights: list(text),
        stats: list(fact),
      })
      .strict(),
    challenges: z
      .object({ ...heading, items: z.array(z.object({ title: text, description: text }).strict()).min(1) })
      .strict()
      .nullable(),
    capabilities: z
      .object({
        ...heading,
        items: z.array(z.object({ icon, iconUrl, title: text, description: text }).strict()).min(1),
      })
      .strict()
      .nullable(),
    process: z
      .object({
        ...heading,
        steps: z
          .array(z.object({ title: text, description: text, duration: optional(text) }).strict())
          .min(1),
      })
      .strict()
      .nullable(),
    results: z
      .object({ ...heading, items: z.array(fact).min(1), note: optional(text) })
      .strict()
      .nullable(),
    serviceIds: z.array(slug),
    faqs: z
      .object({ ...heading, items: z.array(z.object({ question: text, answer: text }).strict()).min(1) })
      .strict()
      .nullable(),
    related: z.array(slug),
    cta: z
      .object({
        heading: text,
        text: text,
        primary: z.object({ label: text, href: hrefSchema }).strict().nullable(),
        highlights: list(text),
      })
      .strict(),
  })
  .strict();
const issues = (schema: z.ZodType, data: unknown) => schema.safeParse(data).error?.issues ?? [];

const body = async (path: string, key?: string) => (await publicGet(path, key)).json();
const expectOk = async (res: Response | Promise<Response>, status = 200) => {
  const r = await res;
  if (r.status !== status) throw new Error(`${r.status}: ${JSON.stringify(await r.json())}`);
  return r.json();
};
const slugs = (rows: { slug: string }[]) => rows.map((r) => r.slug);
const ICON = 'https://res.cloudinary.com/demo/image/upload/v1/icons/chat.svg';

let writer: string;
let mainId: string;
let p1Id: string;
const groupIds = new Map<string, string>();
const created: string[] = []; // solution ids to delete
const createdGroups: string[] = [];

beforeAll(async () => {
  writer = await loginAs('writer@exprovia.test');
  const rows = await db.select({ id: sites.id, slug: sites.slug }).from(sites);
  mainId = rows.find((s) => s.slug === 'exprovia-main')!.id;
  p1Id = rows.find((s) => s.slug === 'portfolio-1')!.id;
  for (const g of await db.select().from(solutionGroups)) groupIds.set(g.slug, g.id);
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  if (created.length) {
    await db
      .delete(contentSiteMappings)
      .where(
        and(eq(contentSiteMappings.entityType, 'SOLUTION'), inArray(contentSiteMappings.entityId, created)),
      );
    await db.delete(solutions).where(inArray(solutions.id, created));
  }
  if (createdGroups.length) {
    await db
      .delete(contentSiteMappings)
      .where(
        and(
          eq(contentSiteMappings.entityType, 'SOLUTION_GROUP'),
          inArray(contentSiteMappings.entityId, createdGroups),
        ),
      );
    await db.delete(solutionGroups).where(inArray(solutionGroups.id, createdGroups));
  }
});

/** A new published solution, on the given sites */
async function newSolution(
  slug: string,
  group: string,
  siteIds: string[],
  extra: Record<string, unknown> = {},
) {
  const res = await expectOk(
    adminReq(writer, 'POST', '/solutions', {
      slug,
      groupId: groupIds.get(group),
      name: `Test ${slug}`,
      summary: 'A test solution.',
      heroHeading: 'Test heading',
      heroIntro: 'Test intro.',
      ctaHeading: 'Talk to us',
      ctaText: 'We reply fast.',
      ...extra,
    }),
    201,
  );
  const id = res.data.id as string;
  created.push(id);
  await expectOk(adminReq(writer, 'POST', `/solutions/${id}/publish`));
  await expectOk(adminReq(writer, 'PUT', `/solutions/${id}/sites`, { siteIds }));
  return id;
}

describe('public: the seeded mock comes back in the website shape', () => {
  it('a full page matches solutionPageSchema and the mock text', async () => {
    const res = await body('/solution-pages/ecommerce-retail', KEY_MAIN);
    expect(issues(pageSchema, res.data)).toEqual([]);
    const mock = SEED_SOLUTIONS.find((p) => p.slug === 'ecommerce-retail')!;
    expect(res.data.hero.heading).toBe(mock.hero.heading);
    expect(res.data.hero.stats).toEqual(mock.hero.stats);
    expect(res.data.challenges.items).toEqual(mock.challenges!.items);
    expect(res.data.capabilities.items).toEqual(
      mock.capabilities!.items.map((c) => ({ icon: null, iconUrl: null, ...c })),
    );
    expect(res.data.cta.primary).toEqual(mock.cta.primary);
    expect(res.data.related).toEqual(mock.related);
    expect(res.data.group).toBe('industry');
    expect(res.data.tone).toBe('p');
    expect(res.data.color).toBe('#5B3DF5');
    expect(res.data.icon).toBeNull();
    expect(res.data.iconUrl).toBeNull();
    expect(res.data.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('every seeded page parses', async () => {
    for (const p of SEED_SOLUTIONS) {
      const res = await body(`/solution-pages/${p.slug}`, KEY_MAIN);
      expect(issues(pageSchema, res.data), p.slug).toEqual([]);
    }
  });

  it('groups: in order, anchor and order from this site', async () => {
    const res = await body('/solution-groups', KEY_MAIN);
    expect(issues(z.array(groupSchema), res.data)).toEqual([]);
    expect(res.data.map((g: { id: string }) => g.id)).toEqual(['industry', 'goal', 'popular']);
    expect(res.data.map((g: { order: number }) => g.order)).toEqual([1, 2, 3]);
    expect(res.data[0].anchor).toBe('industries');
  });

  it('page index: listing fields, by group then place, featured from the mapping', async () => {
    const res = await body('/solution-pages', KEY_MAIN);
    expect(issues(z.array(summarySchema), res.data)).toEqual([]);
    expect(slugs(res.data)).toEqual(SEED_SOLUTIONS.map((p) => p.slug));
    const featured = res.data
      .filter((p: { featured: boolean }) => p.featured)
      .map((p: { slug: string }) => p.slug);
    expect(featured).toEqual(SEED_SOLUTIONS.filter((p) => p.featured).map((p) => p.slug));
  });

  it('unknown or draft page → 404', async () => {
    expect((await publicGet('/solution-pages/no-such-page', KEY_MAIN)).status).toBe(404);
    const res = await expectOk(
      adminReq(writer, 'POST', '/solutions', {
        slug: 'draft-only',
        groupId: groupIds.get('goal'),
        name: 'Draft only',
        summary: 'Not live.',
        heroHeading: 'H',
        heroIntro: 'I',
        ctaHeading: 'C',
        ctaText: 'T',
      }),
      201,
    );
    created.push(res.data.id);
    await expectOk(adminReq(writer, 'PUT', `/solutions/${res.data.id}/sites`, { siteIds: [mainId] }));
    expect((await publicGet('/solution-pages/draft-only', KEY_MAIN)).status).toBe(404);
    expect(slugs((await body('/solution-pages', KEY_MAIN)).data)).not.toContain('draft-only');
  });
});

describe('the four website APIs (like the services)', () => {
  const card = z
    .object({
      slug,
      name: text,
      tone,
      color,
      icon,
      iconUrl,
      imageUrl: z.string().nullable(),
      summary: text,
      featured: z.boolean(),
      updatedAt: z.iso.date(),
    })
    .strict();
  const groupWithCards = groupSchema
    .extend({ featured: z.boolean(), solutions: z.array(card).min(1) })
    .strict();
  const seedSlugs = (group: string) => SEED_SOLUTIONS.filter((p) => p.group === group).map((p) => p.slug);

  it('/solutions page: every group in order, each with its pages', async () => {
    const res = await body('/solutions', KEY_MAIN);
    expect(issues(z.array(groupWithCards), res.data)).toEqual([]);
    expect(res.data.map((g: { id: string }) => g.id)).toEqual(['industry', 'goal', 'popular']);
    for (const g of res.data as { id: string; solutions: { slug: string }[] }[])
      expect(slugs(g.solutions)).toEqual(seedSlugs(g.id));
  });

  it('home: ?featured=true → only the groups on the home page', async () => {
    const res = await body('/solutions?featured=true', KEY_MAIN);
    expect(issues(z.array(groupWithCards), res.data)).toEqual([]);
    expect(res.data.map((g: { id: string }) => g.id)).toEqual(['industry', 'goal']);
    expect((await publicGet('/solutions?featured=yes', KEY_MAIN)).status).toBe(400);
  });

  it('menu: small columns, at most 7 links, hasMore', async () => {
    const res = await body('/solutions/menu', KEY_MAIN);
    expect(res.data.map((c: { id: string }) => c.id)).toEqual(['industry', 'goal', 'popular']);
    expect(res.data[0]).toEqual({
      id: 'industry',
      label: 'By industry',
      href: '/solutions#industries',
      icon: null,
      iconUrl: null,
      tone: 'p',
      color: '#5B3DF5',
      hasMore: false,
      solutions: seedSlugs('industry').map((slug) => ({
        name: SEED_SOLUTIONS.find((p) => p.slug === slug)!.name,
        slug,
        href: `/solutions/${slug}`,
      })),
    });
  });

  it('details: the same page as /solution-pages/:slug; unknown → 404', async () => {
    const a = await body('/solutions/ecommerce-retail', KEY_MAIN);
    const b = await body('/solution-pages/ecommerce-retail', KEY_MAIN);
    expect(a).toEqual(b);
    expect((await publicGet('/solutions/no-such-page', KEY_MAIN)).status).toBe(404);
  });

  it('imageUrl: https only, shown on the cards; "menu" is not a slug', async () => {
    const id = await newSolution('image-rules', 'goal', [mainId]);
    const patch = (b: unknown) => adminReq(writer, 'PATCH', `/solutions/${id}`, b);
    expect((await patch({ imageUrl: 'http://cdn.example.com/a.jpg' })).status).toBe(400);
    await expectOk(patch({ imageUrl: 'https://cdn.example.com/a.jpg' }));
    const goal = (await body('/solutions', KEY_MAIN)).data.find((g: { id: string }) => g.id === 'goal');
    expect(goal.solutions.find((p: { slug: string }) => p.slug === 'image-rules').imageUrl).toBe(
      'https://cdn.example.com/a.jpg',
    );
    expect((await patch({ slug: 'menu' })).status).toBe(400);
  });
});

describe('bootstrap: Solutions columns come from the tables', () => {
  it('one column per group, at most 7 items', async () => {
    const before = await body('/bootstrap', KEY_MAIN);
    const cols = before.data.navigation.megaMenu.filter((c: { menu?: string }) => c.menu === 'solutions');
    expect(cols.map((c: { category_title: string }) => c.category_title)).toEqual([
      'By industry',
      'By business goal',
      'Popular',
    ]);
    expect(cols[0]).toMatchObject({
      id: 'solutions-1',
      href: '/solutions#industries',
      view_all: { label: 'View all', href: '/solutions#industries' },
      tone: 'p',
      color: '#5B3DF5',
      icon: null,
      iconUrl: null,
    });
    expect(cols[0].items[0]).toEqual({
      id: 'solutions-1-1',
      label: 'E-commerce & Retail',
      href: '/solutions/ecommerce-retail',
    });
    expect(cols[0].items).toHaveLength(7);

    // an 8th industry page: still 7 in the menu, but listed in /solution-pages
    await newSolution('eighth-industry', 'industry', [mainId]);
    const after = await body('/bootstrap', KEY_MAIN);
    const industry = after.data.navigation.megaMenu.find((c: { id: string }) => c.id === 'solutions-1');
    expect(industry.items).toHaveLength(7);
    expect(slugs((await body('/solution-pages', KEY_MAIN)).data)).toContain('eighth-industry');
  });
});

describe('per site (content_site_mappings)', () => {
  it('on site A only: listed and opened with A’s key, 404 with B’s', async () => {
    await newSolution('main-only', 'goal', [mainId]);
    expect(slugs((await body('/solution-pages', KEY_MAIN)).data)).toContain('main-only');
    expect((await publicGet('/solution-pages/main-only', KEY_MAIN)).status).toBe(200);
    expect(slugs((await body('/solution-pages', KEY_P1)).data)).not.toContain('main-only');
    expect((await publicGet('/solution-pages/main-only', KEY_P1)).status).toBe(404);
  });

  it('a group not on site B: gone from its groups and menu, its pages stay listed and open', async () => {
    const popular = groupIds.get('popular')!;
    const before = await expectOk(adminReq(writer, 'GET', `/solution-groups/${popular}/sites`));
    await expectOk(
      adminReq(writer, 'PUT', `/solution-groups/${popular}/sites`, {
        siteIds: before.data.siteIds.filter((id: string) => id !== p1Id),
      }),
    );
    try {
      const groups = await body('/solution-groups', KEY_P1);
      expect(groups.data.map((g: { id: string }) => g.id)).toEqual(['industry', 'goal']);
      const menu = (await body('/bootstrap', KEY_P1)).data.navigation.megaMenu;
      expect(menu.map((c: { category_title: string }) => c.category_title)).toEqual([
        'By industry',
        'By business goal',
      ]);
      expect(slugs((await body('/solution-pages', KEY_P1)).data)).toContain('ai-lead-qualification');
      expect((await publicGet('/solution-pages/ai-lead-qualification', KEY_P1)).status).toBe(200);
      // the solution editor warns: its group is not on every site it is on
      const id = (
        await db
          .select({ id: solutions.id })
          .from(solutions)
          .where(eq(solutions.slug, 'ai-lead-qualification'))
      )[0]!.id;
      const s = await expectOk(adminReq(writer, 'GET', `/solutions/${id}/sites`));
      expect(s.data.siteIds).toContain(p1Id);
      expect(s.data.groupSiteIds).not.toContain(p1Id);
    } finally {
      await expectOk(
        adminReq(writer, 'PUT', `/solution-groups/${popular}/sites`, { siteIds: before.data.siteIds }),
      );
    }
  });

  it('featured and group order differ per site (Mappings)', async () => {
    const pages = await expectOk(
      adminReq(writer, 'GET', `/mappings?siteId=${p1Id}&entityType=SOLUTION&limit=500`),
    );
    const row = pages.data.find((m: { entity: { slug: string } }) => m.entity.slug === 'ecommerce-retail');
    await expectOk(adminReq(writer, 'PATCH', `/mappings/${row.id}`, { isFeatured: true }));
    const groups = await expectOk(
      adminReq(writer, 'GET', `/mappings?siteId=${p1Id}&entityType=SOLUTION_GROUP`),
    );
    const ids = groups.data.map((m: { entityId: string }) => m.entityId).reverse();
    await expectOk(
      adminReq(writer, 'PUT', '/mappings/reorder', {
        siteId: p1Id,
        entityType: 'SOLUTION_GROUP',
        entityIds: ids,
      }),
    );
    try {
      const p1 = (await body('/solution-pages', KEY_P1)).data;
      const main = (await body('/solution-pages', KEY_MAIN)).data;
      const feat = (rows: { slug: string; featured: boolean }[]) =>
        rows.find((p) => p.slug === 'ecommerce-retail')!.featured;
      expect(feat(p1)).toBe(true);
      expect(feat(main)).toBe(false);
      expect((await body('/solution-groups', KEY_P1)).data.map((g: { id: string }) => g.id)).toEqual([
        'popular',
        'goal',
        'industry',
      ]);
      expect((await body('/solution-groups', KEY_MAIN)).data.map((g: { id: string }) => g.id)).toEqual([
        'industry',
        'goal',
        'popular',
      ]);
      // the page index follows this site's group order
      expect(p1[0].group).toBe('popular');
    } finally {
      await expectOk(adminReq(writer, 'PATCH', `/mappings/${row.id}`, { isFeatured: false }));
      await expectOk(
        adminReq(writer, 'PUT', '/mappings/reorder', {
          siteId: p1Id,
          entityType: 'SOLUTION_GROUP',
          entityIds: [...ids].reverse(),
        }),
      );
    }
  });

  it('serviceIds and related list only what this site shows', async () => {
    const svc = await db.select({ id: services.id, slug: services.slug }).from(services);
    const ai = svc.find((s) => s.slug === 'ai-automation')!; // on main only (seed)
    const custom = svc.find((s) => s.slug === 'custom-software')!; // on main and portfolio-1
    const mainOnly = await newSolution('rel-main-only', 'goal', [mainId]);
    const id = await newSolution('with-links', 'goal', [mainId, p1Id]);
    await expectOk(adminReq(writer, 'PUT', `/solutions/${id}/services`, { serviceIds: [ai.id, custom.id] }));
    await expectOk(adminReq(writer, 'PUT', `/solutions/${id}/related`, { solutionIds: [mainOnly] }));
    const main = await body('/solution-pages/with-links', KEY_MAIN);
    expect(main.data.serviceIds).toEqual(['ai-automation', 'custom-software']);
    expect(main.data.related).toEqual(['rel-main-only']);
    const p1 = await body('/solution-pages/with-links', KEY_P1);
    expect(p1.data.serviceIds).toEqual(['custom-software']);
    expect(p1.data.related).toEqual([]);
  });

  it('changing sites refreshes the old and the new sites', async () => {
    const id = await newSolution('moving-sites', 'goal', [mainId]);
    const spy = vi.spyOn(Revalidation, 'dispatch');
    await expectOk(adminReq(writer, 'PUT', `/solutions/${id}/sites`, { siteIds: [p1Id] }));
    const [target, reason] = spy.mock.calls.at(-1)!;
    expect(reason).toBe('solution.sites');
    expect(target.siteIds.sort()).toEqual([mainId, p1Id].sort());
    expect(target.tags).toEqual(
      expect.arrayContaining(['solution-pages', 'solution-page:moving-sites', 'bootstrap']),
    );
  });
});

describe('admin rules', () => {
  it('a group with solutions cannot be deleted (409); an empty one can', async () => {
    const res = await adminReq(writer, 'DELETE', `/solution-groups/${groupIds.get('popular')}`);
    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toMatch(/has 5 solutions/);
    const g = await expectOk(
      adminReq(writer, 'POST', '/solution-groups', {
        slug: 'empty-group',
        label: 'Empty',
        title: 'Empty',
        intro: 'Nothing here.',
      }),
      201,
    );
    await expectOk(adminReq(writer, 'PUT', `/solution-groups/${g.data.id}/sites`, { siteIds: [mainId] }));
    await expectOk(adminReq(writer, 'DELETE', `/solution-groups/${g.data.id}`));
    const left = await db
      .select()
      .from(contentSiteMappings)
      .where(eq(contentSiteMappings.entityId, g.data.id));
    expect(left).toEqual([]);
  });

  it('a taken slug or anchor → 409 with a plain message', async () => {
    const res = await adminReq(writer, 'POST', '/solution-groups', {
      slug: 'other',
      anchor: 'industries',
      label: 'X',
      title: 'X',
      intro: 'X',
    });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('SLUG_TAKEN');
  });

  it('related: itself or more than 3 → 400', async () => {
    const id = await newSolution('rel-rules', 'goal', [mainId]);
    expect((await adminReq(writer, 'PUT', `/solutions/${id}/related`, { solutionIds: [id] })).status).toBe(
      400,
    );
    const four = (await db.select({ id: solutions.id }).from(solutions).limit(4)).map((s) => s.id);
    expect((await adminReq(writer, 'PUT', `/solutions/${id}/related`, { solutionIds: four })).status).toBe(
      400,
    );
  });

  it('a bad link, a non-Cloudinary or non-Lucide icon, a lone CTA label → 400; blank means null', async () => {
    const id = await newSolution('field-rules', 'goal', [mainId]);
    const patch = (b: unknown) => adminReq(writer, 'PATCH', `/solutions/${id}`, b);
    expect((await patch({ ctaLabel: 'Go', ctaHref: 'javascript:alert(1)' })).status).toBe(400);
    expect((await patch({ ctaLabel: 'Go', ctaHref: '//evil.example' })).status).toBe(400);
    expect((await patch({ ctaLabel: 'Go' })).status).toBe(400);
    expect((await patch({ iconUrl: 'https://example.com/icon.svg' })).status).toBe(400);
    expect((await patch({ iconUrl: 'https://res.cloudinary.com/demo/icon.png' })).status).toBe(400);
    expect((await patch({ icon: 'LuNotAnIcon' })).status).toBe(400);
    expect((await patch({ icon: 'factory' })).status).toBe(400);
    expect(
      (
        await adminReq(writer, 'PUT', `/solutions/${id}/capabilities`, {
          items: [{ iconUrl: 'http://x.svg', title: 'T', description: 'D' }],
        })
      ).status,
    ).toBe(400);
    await expectOk(
      patch({ icon: 'LuFactory', iconUrl: ICON, ctaLabel: 'Go', ctaHref: '/#contact', heroEyebrow: '' }),
    );
    const page = await body('/solution-pages/field-rules', KEY_MAIN);
    expect(page.data.icon).toBe('LuFactory');
    expect(page.data.iconUrl).toBe(ICON);
    expect(page.data.cta.primary).toEqual({ label: 'Go', href: '/#contact' });
    expect(page.data.hero.eyebrow).toBeNull();
    await expectOk(
      adminReq(writer, 'PUT', `/solutions/${id}/capabilities`, {
        items: [{ icon: 'LuStore', title: 'T', description: 'D' }],
      }),
    );
    const caps = (await body('/solution-pages/field-rules', KEY_MAIN)).data.capabilities.items;
    expect(caps).toEqual([{ icon: 'LuStore', iconUrl: null, title: 'T', description: 'D' }]);
    expect(
      (
        await adminReq(writer, 'PUT', `/solutions/${id}/stats/hero`, {
          items: Array(5).fill({ value: '1', label: 'x' }),
        })
      ).status,
    ).toBe(400);
  });

  it('color: any #RRGGBB, saved in capitals; tone is the nearest of p, s, t; blank → by its place', async () => {
    const id = await newSolution('color-rules', 'goal', [mainId]);
    const patch = (b: unknown) => adminReq(writer, 'PATCH', `/solutions/${id}`, b);
    expect((await patch({ color: 'orange' })).status).toBe(400);
    expect((await patch({ color: '#12345' })).status).toBe(400);
    await expectOk(patch({ color: '#f06a30' }));
    let page = await body('/solution-pages/color-rules', KEY_MAIN);
    expect(page.data.color).toBe('#F06A30');
    expect(page.data.tone).toBe('s');
    await expectOk(patch({ color: '' }));
    page = await body('/solution-pages/color-rules', KEY_MAIN);
    expect(page.data.color).toBe(TONE_HEX[page.data.tone as 'p' | 's' | 't']);
  });

  it('process: its own steps and heading; a new page has none', async () => {
    const id = await newSolution('own-process', 'goal', [mainId]);
    const first = await body('/solution-pages/own-process', KEY_MAIN);
    expect(first.data.process).toBeNull();
    await expectOk(
      adminReq(writer, 'PUT', `/solutions/${id}/sections/process`, {
        heading: 'Our way',
        eyebrow: '',
        intro: null,
      }),
    );
    await expectOk(
      adminReq(writer, 'PUT', `/solutions/${id}/process-steps`, {
        items: [
          { title: 'One', description: 'First.', duration: 'Day 1' },
          { title: 'Two', description: 'Second.', duration: '' },
        ],
      }),
    );
    const own = await body('/solution-pages/own-process', KEY_MAIN);
    expect(own.data.process).toEqual({
      eyebrow: null,
      heading: 'Our way',
      intro: null,
      steps: [
        { title: 'One', description: 'First.', duration: 'Day 1' },
        { title: 'Two', description: 'Second.', duration: null },
      ],
    });
  });

  it('a section switched off is hidden on the page, and its content is kept', async () => {
    const id = await newSolution('section-toggle', 'goal', [mainId]);
    const items = [{ title: 'Slow replies', description: 'Leads wait for days.' }];
    await expectOk(adminReq(writer, 'PUT', `/solutions/${id}/challenges`, { items }));
    const section = (b: Record<string, unknown>) =>
      adminReq(writer, 'PUT', `/solutions/${id}/sections/challenges`, { heading: 'Pain', ...b });
    expect((await body('/solution-pages/section-toggle', KEY_MAIN)).data.challenges.items).toEqual(items);

    await expectOk(section({ enabled: false }));
    expect((await body('/solution-pages/section-toggle', KEY_MAIN)).data.challenges).toBeNull();
    const editor = await expectOk(adminReq(writer, 'GET', `/solutions/${id}`));
    expect(editor.data.sections.challenges).toMatchObject({ enabled: false, heading: 'Pain' });
    expect(editor.data.challenges).toEqual(items);

    // no enabled in the body = on, as before
    await expectOk(section({}));
    const back = await body('/solution-pages/section-toggle', KEY_MAIN);
    expect(back.data.challenges).toMatchObject({ heading: 'Pain', items });
    expect((await section({ enabled: 'no' })).status).toBe(400);
  });

  it('list PUT keeps the order; the editor reads it back', async () => {
    const id = await newSolution('list-order', 'goal', [mainId]);
    const items = ['C', 'A', 'B'].map((t) => ({ question: `${t}?`, answer: t }));
    await expectOk(adminReq(writer, 'PUT', `/solutions/${id}/faqs`, { items }));
    const ed = await expectOk(adminReq(writer, 'GET', `/solutions/${id}`));
    expect(ed.data.faqs).toEqual(items);
    const page = await body('/solution-pages/list-order', KEY_MAIN);
    expect(page.data.faqs.items).toEqual(items);
  });

  it('moving to another group puts it at the end of that group', async () => {
    const id = await newSolution('mover', 'goal', [mainId]);
    const res = await expectOk(
      adminReq(writer, 'PATCH', `/solutions/${id}`, { groupId: groupIds.get('popular') }),
    );
    const popular = await db
      .select({ p: solutions.groupPosition })
      .from(solutions)
      .where(eq(solutions.groupId, groupIds.get('popular')!));
    expect(res.data.groupPosition).toBe(Math.max(...popular.map((r) => r.p)));
    expect((await body('/solution-pages/mover', KEY_MAIN)).data.group).toBe('popular');
  });

  it('publish needs the hero and the CTA (422)', async () => {
    const res = await expectOk(
      adminReq(writer, 'POST', '/solutions', {
        slug: 'no-hero',
        groupId: groupIds.get('goal'),
        name: 'No hero',
        summary: 'S',
        heroHeading: 'H',
        heroIntro: 'I',
        ctaHeading: 'C',
        ctaText: 'T',
      }),
      201,
    );
    created.push(res.data.id);
    await db.update(solutions).set({ heroHeading: '  ' }).where(eq(solutions.id, res.data.id));
    expect((await adminReq(writer, 'POST', `/solutions/${res.data.id}/publish`)).status).toBe(422);
  });
});

describe('revalidation', () => {
  it('a service change also refreshes the solution pages that list it', async () => {
    const [ai] = await db
      .select({ id: services.id })
      .from(services)
      .where(eq(services.slug, 'ai-automation'));
    const id = await newSolution('lists-ai', 'goal', [p1Id]);
    await expectOk(adminReq(writer, 'PUT', `/solutions/${id}/services`, { serviceIds: [ai!.id] }));
    const target = await Revalidation.collect('SERVICE', ai!.id);
    expect(target.tags).toContain('solution-page:lists-ai');
    expect(target.tags).toContain('service-page:ai-automation');
    expect(target.siteIds).toContain(p1Id);
  });

  it('a group change refreshes the lists and every page of the group', async () => {
    const t = await Revalidation.collectSolutionGroup(groupIds.get('popular')!);
    expect(t.tags).toEqual(
      expect.arrayContaining([
        'solution-groups',
        'solution-pages',
        'bootstrap',
        'solution-page:ai-lead-qualification',
      ]),
    );
    expect(t.siteIds).toContain(mainId);
  });

  it('a solution change refreshes the pages that list it as related', async () => {
    const [s] = await db
      .select({ id: solutions.id })
      .from(solutions)
      .where(eq(solutions.slug, 'support-agent-24-7'));
    const t = await Revalidation.collectSolution(s!.id);
    expect(t.tags).toContain('solution-groups');
    expect(t.tags).toContain('solution-page:support-agent-24-7');
    expect(t.tags).toContain('solution-page:ecommerce-retail'); // lists it as related
  });

  it('reordering solution mappings refreshes the solution group list', async () => {
    const rows = await db
      .select({ entityId: contentSiteMappings.entityId })
      .from(contentSiteMappings)
      .where(and(eq(contentSiteMappings.siteId, mainId), eq(contentSiteMappings.entityType, 'SOLUTION')))
      .orderBy(asc(contentSiteMappings.displayOrder));
    const spy = vi.spyOn(Revalidation, 'dispatch');
    await expectOk(
      adminReq(writer, 'PUT', '/mappings/reorder', {
        siteId: mainId,
        entityType: 'SOLUTION',
        entityIds: rows.map((r) => r.entityId),
      }),
    );
    const [target] = spy.mock.calls.at(-1)!;
    expect(target.tags).toEqual(expect.arrayContaining(['solution-groups', 'solution-pages', 'bootstrap']));
  });
});
