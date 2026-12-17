import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import { db } from '../src/config/db';
import { sites, workIntegrations, workItems, workTechnologies } from '../src/db/schema';
import { KEY_MAIN, KEY_P1, adminReq, loginAs, publicGet } from './helpers';

/*
 * The /work grid of a website: search, filters, sort and pages are done on the server (GET /work/cards),
 * and GET /work/filters says what the filters offer. Every project here has "Zqgrid" in its name, so
 * ?q=zqgrid shows only these, whatever else the test DB holds.
 */

const ok = async (res: Response | Promise<Response>, status = 200) => {
  const r = await res;
  expect(r.status, await r.clone().text()).toBe(status);
  return r.json();
};

type Card = { slug: string; [key: string]: unknown };
const cards = async (query: string, key = KEY_MAIN) => {
  const body = await ok(publicGet(`/work/cards?${query}`, key));
  return { slugs: (body.data as Card[]).map((c) => c.slug), data: body.data as Card[], meta: body.meta };
};
const fieldsOf = async (res: Response) =>
  ((await res.json()).error.details as { path: string }[]).map((d) => d.path);

describe('work: the /work grid on the server', () => {
  let writer: string;
  const c: Record<string, string> = {};
  const works: string[] = [];
  const industries: string[] = [];

  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
    const [main] = await db.select({ id: sites.id }).from(sites).where(eq(sites.slug, 'exprovia-main'));
    for (const r of [
      ...(await db
        .select({ id: workTechnologies.id, slug: workTechnologies.slug })
        .from(workTechnologies)
        .where(inArray(workTechnologies.slug, ['aws', 'react', 'wordpress']))),
      ...(await db
        .select({ id: workIntegrations.id, slug: workIntegrations.slug })
        .from(workIntegrations)
        .where(inArray(workIntegrations.slug, ['awin', 'cookieyes']))),
    ])
      c[r.slug] = r.id;
    for (const [slug, name] of [
      ['qa-grid-rentals', 'QA Grid Rentals'],
      ['qa-grid-media', 'QA Grid Media'],
    ] as const) {
      const made = await ok(
        adminReq(writer, 'POST', '/work-categories', { slug, name, status: 'published' }),
        201,
      );
      industries.push(made.data.id);
      c[slug] = made.data.id;
    }

    // [slug, title, industry, platforms, built with, plugins, feature, page published, days ago]
    const projects = [
      [
        'qa-grid-alpha',
        'Alpha Zqgrid',
        'qa-grid-rentals',
        ['wordpress'],
        [],
        ['awin'],
        'Rental listings',
        true,
        3,
      ],
      ['qa-grid-beta', 'beta Zqgrid', 'qa-grid-media', [], ['react'], ['cookieyes'], null, true, 2],
      [
        'qa-grid-gamma',
        'Gamma Zqgrid',
        'qa-grid-rentals',
        ['aws'],
        ['react'],
        [],
        'Booking calendar',
        false,
        1,
      ],
    ] as const;
    for (const [slug, title, industry, platforms, builtWith, plugins, feature, page, daysAgo] of projects) {
      const id = (await ok(adminReq(writer, 'POST', '/work', { slug, title }), 201)).data.id as string;
      works.push(id);
      await ok(
        adminReq(writer, 'PATCH', `/work/${id}`, {
          screenshotSrc: `/images/work/${slug}.png`,
          screenshotAlt: title,
          liveUrl: `https://www.${slug}.example.com/home`,
          categoryIds: [c[industry]],
          platformIds: platforms.map((x) => c[x]),
          builtWithIds: builtWith.map((x) => c[x]),
          features: feature ? [{ icon: null, name: feature }] : [],
          integrationGroups: plugins.length
            ? [{ name: 'Tools', items: plugins.map((x) => ({ integrationId: c[x], title: x })) }]
            : [],
        }),
      );
      await ok(adminReq(writer, 'PUT', `/work/${id}/sites`, { siteIds: [main!.id] }));
      await ok(adminReq(writer, 'POST', `/work/${id}/publish`));
      if (page) await ok(adminReq(writer, 'POST', `/work/${id}/page/publish`));
      // "Newest" sorts by the day it was added
      await db
        .update(workItems)
        .set({ createdAt: new Date(Date.now() - daysAgo * 86_400_000) })
        .where(eq(workItems.id, id));
    }
    // a draft never shows
    const draft = (
      await ok(adminReq(writer, 'POST', '/work', { slug: 'qa-grid-draft', title: 'Draft Zqgrid' }), 201)
    ).data.id as string;
    works.push(draft);
  });

  afterAll(async () => {
    for (const id of works) await adminReq(writer, 'DELETE', `/work/${id}`);
    for (const id of industries) await adminReq(writer, 'DELETE', `/work-categories/${id}`);
  });

  it('a card carries only what the grid shows', async () => {
    const { data, meta } = await cards('q=zqgrid');
    expect(meta).toEqual({ total: 3, nextCursor: null, hasMore: false });
    const alpha = data.find((x) => x.slug === 'qa-grid-alpha')!;
    expect(Object.keys(alpha).sort()).toEqual(
      [
        'featuredImage',
        'hasPage',
        'industries',
        'liveSite',
        'platforms',
        'plugins',
        'slug',
        'summary',
        'title',
      ].sort(),
    );
    expect(alpha).toMatchObject({
      hasPage: true,
      title: 'Alpha Zqgrid',
      // no short description written: the line is made from the stack and the first feature
      summary: 'Built with WordPress, featuring rental listings.',
      featuredImage: { src: '/images/work/qa-grid-alpha.png', alt: 'Alpha Zqgrid' },
      industries: [{ slug: 'qa-grid-rentals', name: 'QA Grid Rentals' }],
      platforms: [{ slug: 'wordpress', name: 'WordPress' }],
      plugins: [{ slug: 'awin', name: 'AWIN' }],
      liveSite: { url: 'https://www.qa-grid-alpha.example.com/home', domain: 'qa-grid-alpha.example.com' },
    });
    // platforms then the tools it is built with; no page → no link
    const gamma = data.find((x) => x.slug === 'qa-grid-gamma')!;
    expect((gamma.platforms as Card[]).map((x) => x.slug)).toEqual(['aws', 'react']);
    expect(gamma.hasPage).toBe(false);
  });

  it('sorts newest first by default, or by name (A–Z, any case)', async () => {
    expect((await cards('q=zqgrid')).slugs).toEqual(['qa-grid-gamma', 'qa-grid-beta', 'qa-grid-alpha']);
    expect((await cards('q=zqgrid&sort=az')).slugs).toEqual([
      'qa-grid-alpha',
      'qa-grid-beta',
      'qa-grid-gamma',
    ]);
  });

  it('pages by cursor: no card twice, none missed, in both sorts', async () => {
    for (const sort of ['newest', 'az']) {
      const first = await cards(`q=zqgrid&sort=${sort}&limit=2`);
      expect(first.slugs).toHaveLength(2);
      expect(first.meta).toMatchObject({ total: 3, hasMore: true });
      const next = await cards(`q=zqgrid&sort=${sort}&limit=2&cursor=${first.meta.nextCursor}`);
      expect(next.meta).toMatchObject({ total: 3, hasMore: false, nextCursor: null });
      const all = (await cards(`q=zqgrid&sort=${sort}`)).slugs;
      expect([...first.slugs, ...next.slugs]).toEqual(all);
    }
  });

  it('12 a page unless ?limit=', async () => {
    const { meta } = await cards('');
    expect(meta.total).toBeGreaterThanOrEqual(3);
    const page = await cards('');
    expect(page.slugs.length).toBe(Math.min(12, meta.total));
  });

  it('filters by industry, platform or tool, and plugin; together all must match', async () => {
    expect((await cards('q=zqgrid&industry=qa-grid-rentals')).slugs).toEqual([
      'qa-grid-gamma',
      'qa-grid-alpha',
    ]);
    // a tool it is built with counts as a platform
    expect((await cards('q=zqgrid&platform=react')).slugs).toEqual(['qa-grid-gamma', 'qa-grid-beta']);
    expect((await cards('q=zqgrid&plugin=cookieyes')).slugs).toEqual(['qa-grid-beta']);
    expect((await cards('q=zqgrid&industry=qa-grid-rentals&platform=react')).slugs).toEqual([
      'qa-grid-gamma',
    ]);
    const none = await cards('industry=no-such-industry');
    expect(none).toMatchObject({ slugs: [], meta: { total: 0, hasMore: false } });
  });

  it('searches the name, industries, features, platforms and plugins', async () => {
    expect((await cards('q=ALPHA zqgrid')).slugs).toEqual(['qa-grid-alpha']);
    expect((await cards('q=grid media')).slugs).toEqual(['qa-grid-beta']);
    expect((await cards('q=booking cal')).slugs).toEqual(['qa-grid-gamma']);
    expect((await cards('q=zqgrid&sort=az')).slugs).toHaveLength(3);
    const plugin = (await cards('q=cookieye')).slugs;
    expect(plugin).toContain('qa-grid-beta');
    expect(plugin).not.toContain('qa-grid-alpha');
    // % is a letter here, not a wildcard
    expect((await cards('q=%25%25')).slugs).toEqual([]);
  });

  it('bad input is 400 on the field', async () => {
    const short = await publicGet('/work/cards?q=a', KEY_MAIN);
    expect(short.status).toBe(400);
    expect(await fieldsOf(short)).toContain('q');
    for (const q of ['sort=price', 'limit=0', 'limit=49', 'industry=Bad Slug', 'cursor=nope']) {
      const res = await publicGet(`/work/cards?${q}`, KEY_MAIN);
      expect(res.status, q).toBe(400);
    }
    // a cursor made for the other sort would skip or repeat cards
    const { meta } = await cards('q=zqgrid&sort=az&limit=1');
    const mixed = await publicGet(`/work/cards?q=zqgrid&sort=newest&cursor=${meta.nextCursor}`, KEY_MAIN);
    expect(mixed.status).toBe(400);
    expect(await fieldsOf(mixed)).toContain('cursor');
  });

  it('another website gets none of them; no key is 401', async () => {
    expect((await cards('q=zqgrid', KEY_P1)).slugs).toEqual([]);
    expect((await publicGet('/work/cards', '')).status).toBe(401);
  });

  it('the filters say what they offer, with counts', async () => {
    const data = (await ok(publicGet('/work/filters', KEY_MAIN))).data;
    expect(data.total).toBeGreaterThanOrEqual(3);
    expect(data.industries).toEqual(
      expect.arrayContaining([
        { slug: 'qa-grid-rentals', name: 'QA Grid Rentals', count: 2 },
        { slug: 'qa-grid-media', name: 'QA Grid Media', count: 1 },
      ]),
    );
    const react = data.platforms.find((x: { slug: string }) => x.slug === 'react');
    expect(react.count).toBeGreaterThanOrEqual(2);
    expect(data.plugins.map((x: { slug: string }) => x.slug)).toEqual(
      expect.arrayContaining(['awin', 'cookieyes']),
    );
    // most used first
    const counts = data.platforms.map((x: { count: number }) => x.count);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
    expect(data.popular.length).toBeLessThanOrEqual(6);
    for (const p of data.popular) expect(['platform', 'plugin']).toContain(p.param);
    // the other site has none of these
    const other = (await ok(publicGet('/work/filters', KEY_P1))).data;
    expect(other.industries.map((x: { slug: string }) => x.slug)).not.toContain('qa-grid-rentals');
  });

  it('no project can take an address the API uses', async () => {
    for (const slug of ['cards', 'featured', 'filters', 'industries']) {
      const res = await adminReq(writer, 'POST', '/work', { slug, title: 'Taken' });
      expect(res.status).toBe(400);
      expect(await fieldsOf(res)).toContain('slug');
    }
  });
});
