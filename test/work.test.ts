import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq, inArray, sql } from 'drizzle-orm';
import { db } from '../src/config/db';
import {
  caseStudies,
  sites,
  workIntegrationGroups,
  workIntegrations,
  workSizes,
  workTechnologies,
} from '../src/db/schema';
import { Revalidation } from '../src/services/revalidation.service';
import { KEY_MAIN, KEY_P1, adminReq, loginAs, publicGet } from './helpers';

// Work = projects for a portfolio site: the /work list and one page per project. Features,
// technologies and plugins are a shared catalog; a project picks them by id, in order.

const ok = async (res: Response | Promise<Response>, status = 200) => {
  const r = await res;
  expect(r.status, await r.clone().text()).toBe(status);
  return r.json();
};
const fieldsOf = async (res: Response) =>
  ((await res.json()).error?.details ?? []).map((d: { path: string }) => d.path);

describe('work: no jsonb', () => {
  it('no Work table has a json or jsonb column', async () => {
    const rows = await db.execute(sql`
      SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name LIKE 'work%'
        AND data_type IN ('jsonb', 'json')`);
    expect([...rows]).toEqual([]);
  });
});

describe('work: catalog', () => {
  let writer: string;
  const made: { path: string; id: string }[] = [];
  const add = async (path: string, body: object) => {
    const data = (await ok(adminReq(writer, 'POST', path, body), 201)).data;
    made.push({ path, id: data.id });
    return data;
  };

  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
  });
  afterAll(async () => {
    for (const m of made.reverse()) await adminReq(writer, 'DELETE', `${m.path}/${m.id}`);
  });

  it('a technology keeps its "compared with" alternatives in order', async () => {
    const t = await add('/work-technologies', {
      slug: 'qa-tech',
      name: 'QA Tech',
      layer: 'Platform',
      summary: 'Short.',
      whyUsed: 'Because.',
      compareNote: 'Better than both.',
      alternatives: ['Alpha', 'Beta'],
    });
    expect(t.alternatives).toEqual(['Alpha', 'Beta']);
    const patched = await ok(
      adminReq(writer, 'PATCH', `/work-technologies/${t.id}`, { alternatives: ['Beta'] }),
    );
    expect(patched.data).toMatchObject({ name: 'QA Tech', layer: 'Platform', alternatives: ['Beta'] });
    // a field that is not sent stays
    await ok(adminReq(writer, 'PATCH', `/work-technologies/${t.id}`, { summary: 'Shorter.' }));
    expect((await ok(adminReq(writer, 'GET', `/work-technologies/${t.id}`))).data.alternatives).toEqual([
      'Beta',
    ]);
  });

  it('bad input is a 400 on the field', async () => {
    const icon = await adminReq(writer, 'POST', '/work-integration-groups', {
      slug: 'qa-stage-x',
      name: 'X',
      icon: 'chat',
    });
    expect(icon.status).toBe(400);
    expect(await fieldsOf(icon)).toContain('icon');
    const logo = await adminReq(writer, 'POST', '/work-integrations', {
      slug: 'qa-plugin-x',
      name: 'X',
      logoSrc: 'http://example.com/x.png',
    });
    expect(await fieldsOf(logo)).toContain('logoSrc');
    const group = await adminReq(writer, 'POST', '/work-integrations', {
      slug: 'qa-plugin-y',
      name: 'Y',
      groupId: '6f1c9a4e-2b7d-4c1a-9e3f-1a2b3c4d5e6f',
    });
    expect(await fieldsOf(group)).toContain('groupId');
  });

  it('sizes and stages keep their order', async () => {
    const a = await add('/work-sizes', { slug: 'qa-size-a', name: 'QA A' });
    const b = await add('/work-sizes', { slug: 'qa-size-b', name: 'QA B' });
    const list = (await ok(adminReq(writer, 'GET', '/work-sizes'))).data as { id: string }[];
    const ids = list.map((x) => x.id);
    expect(ids.indexOf(a.id)).toBeLessThan(ids.indexOf(b.id));
    const swapped = ids.filter((x) => x !== a.id && x !== b.id).concat([b.id, a.id]);
    await ok(adminReq(writer, 'PUT', '/work-sizes/reorder', { ids: swapped }));
    const after = ((await ok(adminReq(writer, 'GET', '/work-sizes'))).data as { id: string }[]).map(
      (x) => x.id,
    );
    expect(after.slice(-2)).toEqual([b.id, a.id]);
    // every id exactly once
    expect((await adminReq(writer, 'PUT', '/work-sizes/reorder', { ids: [a.id] })).status).toBe(400);
    // back to the usual order for the tests below
    await ok(adminReq(writer, 'PUT', '/work-sizes/reorder', { ids }));
  });

  it('a lead manager cannot touch the catalog', async () => {
    const leads = await loginAs('leads@exprovia.test');
    expect((await adminReq(leads, 'GET', '/work-technologies')).status).toBe(403);
    expect((await adminReq(leads, 'GET', '/work')).status).toBe(403);
  });
});

describe('work: one project, admin and website', () => {
  let writer: string;
  let mainId: string;
  let industryId: string;
  let workId: string;
  let otherId: string;
  const c: Record<string, string> = {};

  const getWork = async () => (await ok(adminReq(writer, 'GET', `/work/${workId}`))).data;
  const patch = (body: object) => adminReq(writer, 'PATCH', `/work/${workId}`, body);
  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
    const [main] = await db.select({ id: sites.id }).from(sites).where(eq(sites.slug, 'exprovia-main'));
    mainId = main!.id;
    // the seeded catalog (src/db/seedWorkCatalog.ts)
    const rows = [
      ...(await db
        .select({ id: workTechnologies.id, slug: workTechnologies.slug })
        .from(workTechnologies)
        .where(inArray(workTechnologies.slug, ['aws', 'nextjs', 'react', 'tailwind-css']))),
      ...(await db
        .select({ id: workIntegrations.id, slug: workIntegrations.slug })
        .from(workIntegrations)
        .where(inArray(workIntegrations.slug, ['awin', 'cookieyes', 'igodigital']))),
    ];
    for (const r of rows) c[r.slug] = r.id;
    // the project sizes the migration writes (One Page … Enterprise)
    for (const r of await db.select({ id: workSizes.id, slug: workSizes.slug }).from(workSizes))
      c[`size:${r.slug}`] = r.id;
    industryId = (
      await ok(
        adminReq(writer, 'POST', '/work-categories', {
          slug: 'qa-travel',
          name: 'QA Travel',
          status: 'published',
        }),
        201,
      )
    ).data.id;
    const created = await ok(
      adminReq(writer, 'POST', '/work', { title: 'QA Villas', slug: 'qa-villas', tagline: 'Luxury villas' }),
      201,
    );
    workId = created.data.id;
    expect(created.data).toMatchObject({ title: 'QA Villas', tagline: 'Luxury villas', status: 'draft' });
    otherId = (await ok(adminReq(writer, 'POST', '/work', { title: 'QA Other', slug: 'qa-other' }), 201)).data
      .id;
  });

  afterAll(async () => {
    await adminReq(writer, 'DELETE', `/work/${workId}`);
    await adminReq(writer, 'DELETE', `/work/${otherId}`);
    await adminReq(writer, 'DELETE', `/work-categories/${industryId}`);
  });

  it('each tab saves only its own keys; a list that is sent is replaced', async () => {
    await ok(
      patch({
        liveUrl: 'https://villas.example.com',
        screenshotSrc: 'https://res.cloudinary.com/demo/image/upload/villas.png',
        screenshotAlt: 'The villas home page',
        theme: 'Next.js (React)',
        sizeFromId: c['size:large'],
        sizeToId: c['size:enterprise'],
      }),
    );
    await ok(
      patch({
        categoryIds: [industryId],
        features: [
          { icon: 'LuHouse', name: 'Property Listings' },
          { icon: '', name: 'A/B Testing' },
        ],
        platformIds: [c.aws, c.nextjs],
        builtWithIds: [c.react, c['tailwind-css']],
        integrationGroups: [
          {
            icon: 'LuMail',
            stage: 'Follow up',
            name: 'Email, CRM & partners',
            description: 'Email marketing and affiliates.',
            items: [
              { integrationId: c.awin, title: 'AWIN', note: 'Affiliate partner tracking and payouts.' },
            ],
          },
          {
            icon: 'LuShieldCheck',
            stage: 'Stay safe',
            name: 'Security & privacy',
            items: [{ integrationId: c.cookieyes, title: 'CookieYes', note: 'Cookie consent banner.' }],
          },
          {
            stage: 'Extend',
            name: 'More tools',
            items: [{ integrationId: c.igodigital, title: 'iGoDigital' }],
          },
          { name: 'Nothing here yet', items: [] },
        ],
      }),
    );
    // the date is the day the project was added: there is no field for it
    expect((await patch({ launchedOn: '2026-05-01' })).status).toBe(400);
    const w = await getWork();
    expect(w).toMatchObject({
      theme: 'Next.js (React)',
      sizeFromId: c['size:large'],
    });
    expect(w.features).toEqual([
      { icon: 'LuHouse', name: 'Property Listings' },
      { icon: null, name: 'A/B Testing' },
    ]);
    expect(w.platforms.map((x: { slug: string }) => x.slug)).toEqual(['aws', 'nextjs']);
    expect(w.builtWith.map((x: { slug: string }) => x.slug)).toEqual(['react', 'tailwind-css']);
    expect(w.integrationGroups).toHaveLength(4);
    expect(w.integrationGroups[0]).toMatchObject({
      icon: 'LuMail',
      stage: 'Follow up',
      name: 'Email, CRM & partners',
      items: [{ slug: 'awin', title: 'AWIN', note: 'Affiliate partner tracking and payouts.' }],
    });
    expect(w.integrationGroups[2].items[0]).toMatchObject({ slug: 'igodigital', note: null });
    // only the platforms are sent: built with stays
    await ok(patch({ platformIds: [c.nextjs] }));
    const again = await getWork();
    expect(again.platforms.map((x: { slug: string }) => x.slug)).toEqual(['nextjs']);
    expect(again.builtWith).toHaveLength(2);
    await ok(patch({ platformIds: [c.aws, c.nextjs] }));
  });

  it('refuses what cannot be right, on the field', async () => {
    // a technology in both lists, also when only one list is sent
    expect(await fieldsOf(await patch({ builtWithIds: [c.aws] }))).toContain('builtWithIds');
    expect(await fieldsOf(await patch({ platformIds: [c.react], builtWithIds: [c.react] }))).toContain(
      'builtWithIds',
    );
    // size To smaller than From, also when From is already saved
    expect(await fieldsOf(await patch({ sizeToId: c['size:small'] }))).toContain('sizeToId');
    expect(await fieldsOf(await patch({ sizeFromId: '6f1c9a4e-2b7d-4c1a-9e3f-1a2b3c4d5e6f' }))).toContain(
      'sizeFromId',
    );
    // the same pick twice, an id that does not exist, itself as similar
    expect(
      await fieldsOf(
        await patch({ features: [{ name: 'A/B Testing' }, { name: 'a/b testing' }, { name: '' }] }),
      ),
    ).toEqual(expect.arrayContaining(['features.1.name', 'features.2.name']));
    expect(await fieldsOf(await patch({ features: [{ icon: 'chat', name: 'X' }] }))).toContain(
      'features.0.icon',
    );
    const card = (integrationId: string) => ({ name: 'Card', items: [{ integrationId, title: 'Plugin' }] });
    expect(
      await fieldsOf(await patch({ integrationGroups: [card('6f1c9a4e-2b7d-4c1a-9e3f-1a2b3c4d5e6f')] })),
    ).toContain('integrationGroups');
    // one plugin in two cards; a card with no name; a plugin with no title
    expect(
      await fieldsOf(
        await patch({
          integrationGroups: [
            card(c.awin!),
            card(c.awin!),
            { name: '', items: [{ integrationId: c.cookieyes, title: '' }] },
          ],
        }),
      ),
    ).toEqual(
      expect.arrayContaining([
        'integrationGroups.1.items.0.integrationId',
        'integrationGroups.2.name',
        'integrationGroups.2.items.0.title',
      ]),
    );
    expect(await fieldsOf(await patch({ relatedIds: [workId] }))).toContain('relatedIds');
    expect(await fieldsOf(await patch({ liveUrl: 'http://villas.example.com' }))).toContain('liveUrl');
    expect((await patch({})).status).toBe(400);
    // nothing was changed by the refused saves
    expect((await getWork()).sizeToId).toBe(c['size:enterprise']);
  });

  it('the card and the page are published apart, like a service; both need the image and an industry', async () => {
    for (const path of ['publish', 'page/publish']) {
      const other = await adminReq(writer, 'POST', `/work/${otherId}/${path}`);
      expect(other.status).toBe(400);
      expect(await fieldsOf(other)).toContain('screenshotSrc');
    }
    await ok(adminReq(writer, 'PUT', `/work/${workId}/sites`, { siteIds: [mainId] }));
    await ok(adminReq(writer, 'POST', `/work/${workId}/publish`));
    const cardOf = async () =>
      ((await (await publicGet('/work', KEY_MAIN)).json()).data as { slug: string; hasPage: boolean }[]).find(
        (x) => x.slug === 'qa-villas',
      );
    // the card is live, the page is not yet
    expect((await cardOf())?.hasPage).toBe(false);
    expect((await publicGet('/work/qa-villas', KEY_MAIN)).status).toBe(404);
    const opened = await ok(adminReq(writer, 'POST', `/work/${workId}/page/publish`));
    expect(opened.data).toMatchObject({ status: 'published', pagePublished: true });
    expect((await cardOf())?.hasPage).toBe(true);
    expect((await publicGet('/work/qa-villas', KEY_MAIN)).status).toBe(200);
    // hiding the page keeps the card
    await ok(adminReq(writer, 'POST', `/work/${workId}/page/unpublish`));
    expect((await cardOf())?.hasPage).toBe(false);
    expect((await publicGet('/work/qa-villas', KEY_MAIN)).status).toBe(404);
    await ok(adminReq(writer, 'POST', `/work/${workId}/page/publish`));
    // there is no Archive any more
    expect((await adminReq(writer, 'POST', `/work/${workId}/archive`)).status).toBe(404);
  });

  it('the website gets the card and the industry counts; another site gets nothing', async () => {
    const list = (await (await publicGet('/work', KEY_MAIN)).json()).data;
    const card = list.find((x: { slug: string }) => x.slug === 'qa-villas');
    expect(card).toMatchObject({
      title: 'QA Villas',
      tagline: 'Luxury villas',
      liveUrl: 'https://villas.example.com',
      screenshot: {
        src: expect.stringContaining('villas.png'),
        alt: 'The villas home page',
        width: null,
        height: null,
      },
      size: { from: 'large', to: 'enterprise' },
      createdAt: new Date().toISOString().slice(0, 10),
      launchedOn: new Date().toISOString().slice(0, 10),
      featured: false,
      industries: [{ slug: 'qa-travel', name: 'QA Travel' }],
    });
    expect(card).not.toHaveProperty('tags');
    expect(card.platforms[0]).toEqual({ slug: 'aws', name: 'AWS', logo: null });
    expect(card.features[0]).toEqual({
      slug: 'property-listings',
      name: 'Property Listings',
      icon: 'LuHouse',
    });
    const byIndustry = (await (await publicGet('/work?industry=qa-travel', KEY_MAIN)).json()).data;
    expect(byIndustry.map((x: { slug: string }) => x.slug)).toEqual(['qa-villas']);
    const industries = (await (await publicGet('/work/industries', KEY_MAIN)).json()).data;
    expect(industries).toContainEqual({ slug: 'qa-travel', name: 'QA Travel', count: 1 });

    expect(
      (await (await publicGet('/work', KEY_P1)).json()).data.map((x: { slug: string }) => x.slug),
    ).not.toContain('qa-villas');
    expect((await publicGet('/work/qa-villas', KEY_P1)).status).toBe(404);
    expect((await publicGet('/work/qa-other', KEY_MAIN)).status).toBe(404); // a draft
  });

  it('the page has the stack with reasons and the project’s plugin cards', async () => {
    const page = (await (await publicGet('/work/qa-villas', KEY_MAIN)).json()).data;
    expect(page.stackSection.items.map((t: { slug: string; role: string }) => [t.slug, t.role])).toEqual([
      ['aws', 'platform'],
      ['nextjs', 'platform'],
      ['react', 'built_with'],
      ['tailwind-css', 'built_with'],
    ]);
    expect(page.stackSection.items[1]).toMatchObject({
      layer: 'Platform',
      alternatives: ['WordPress themes', 'Gatsby'],
      whyUsed: expect.any(String),
    });
    const stages = page.pluginSection.groups.map((g: { slug: string | null; items: { slug: string }[] }) => [
      g.slug,
      g.items.map((i) => i.slug),
    ]);
    expect(stages).toEqual([
      ['email-crm-partners', ['awin']],
      ['security-privacy', ['cookieyes']],
      ['more-tools', ['igodigital']],
    ]);
    // the project's own cards and text; the card with no plugins is left out
    expect(page.pluginSection.groups[0]).toMatchObject({
      stage: 'Follow up',
      name: 'Email, CRM & partners',
      description: 'Email marketing and affiliates.',
      icon: 'LuMail',
      items: [{ slug: 'awin', name: 'AWIN', note: 'Affiliate partner tracking and payouts.' }],
    });
    expect(page).not.toHaveProperty('overview');
    expect(page).toMatchObject({
      caseStudies: [],
      seo: { title: 'QA Villas', description: 'Luxury villas' },
    });
    expect(page.faqSection.items).toEqual([]);
    // only what the page shows: the card fields and the raw lists are not sent again
    expect(Object.keys(page).sort()).toEqual(
      [
        'caseStudies',
        'faqSection',
        'featuredImage',
        'heroSection',
        'next',
        'overviewSection',
        'pluginSection',
        'previous',
        'seo',
        'similar',
        'slug',
        'stackSection',
        'title',
        'workflowSection',
      ].sort(),
    );
    expect(Array.isArray(page.similar)).toBe(true);
    expect(page.similar.map((x: { slug: string }) => x.slug)).not.toContain('qa-villas');
  });

  it('FAQ and similar projects: hand-picked first, live ones only', async () => {
    await ok(patch({ faqs: [{ question: 'Is it live?', answer: 'Yes.' }], relatedIds: [otherId] }));
    let page = (await (await publicGet('/work/qa-villas', KEY_MAIN)).json()).data;
    expect(page.faqSection.items).toEqual([{ question: 'Is it live?', answer: 'Yes.' }]);
    // the other project is a draft: not similar, not next
    expect(page.similar.map((x: { slug: string }) => x.slug)).not.toContain('qa-other');
    await ok(
      adminReq(writer, 'PATCH', `/work/${otherId}`, {
        screenshotSrc: '/images/work/other.png',
        screenshotAlt: 'Other',
        categoryIds: [industryId],
      }),
    );
    await ok(adminReq(writer, 'PUT', `/work/${otherId}/sites`, { siteIds: [mainId] }));
    await ok(adminReq(writer, 'POST', `/work/${otherId}/publish`));
    // a live card without a page is not linked from another page
    page = (await (await publicGet('/work/qa-villas', KEY_MAIN)).json()).data;
    expect(page.similar.map((x: { slug: string }) => x.slug)).not.toContain('qa-other');
    expect([page.previous?.slug, page.next?.slug]).not.toContain('qa-other');
    await ok(adminReq(writer, 'POST', `/work/${otherId}/page/publish`));
    page = (await (await publicGet('/work/qa-villas', KEY_MAIN)).json()).data;
    expect(page.similar[0].slug).toBe('qa-other');
    const neighbours = [page.previous?.slug, page.next?.slug];
    expect(neighbours).toContain('qa-other');
  });

  it('the stack section starts written out, and each technology is written for this project only', async () => {
    const pageOf = async () => (await (await publicGet('/work/qa-villas', KEY_MAIN)).json()).data;
    type Tech = {
      id: string;
      slug: string;
      layer: string | null;
      summary: string | null;
      whyUsed: string | null;
      compareNote: string | null;
      alternatives: string[];
    };
    const entry = (x: Tech) => ({
      technologyId: x.id,
      layer: x.layer,
      summary: x.summary,
      whyUsed: x.whyUsed,
      compareNote: x.compareNote,
      alternatives: x.alternatives,
    });
    expect((await pageOf()).stackSection).toMatchObject({
      eyebrow: 'Tech stack',
      title: 'What it is built with,',
      titleAccent: 'and why',
      intro:
        'Every layer behind QA Villas, from the foundation up: what each one does and why it was the right fit over the usual alternatives.',
    });
    // a technology starts with the catalog's text
    const start: Tech[] = (await getWork()).platforms;
    expect(start.find((x) => x.slug === 'nextjs')).toMatchObject({
      layer: 'Platform',
      alternatives: ['WordPress themes', 'Gatsby'],
      whyUsed: expect.any(String),
    });

    // written here: the page changes, the catalog does not
    await ok(
      patch({
        stackTitleAccent: '',
        platforms: start.map((x) =>
          x.slug === 'nextjs'
            ? {
                technologyId: x.id,
                layer: 'Framework',
                summary: 'Fast pages.',
                whyUsed: 'For SEO.',
                compareNote: '',
                alternatives: ['Remix'],
              }
            : entry(x),
        ),
      }),
    );
    const page = await pageOf();
    expect(page.stackSection.titleAccent).toBeNull();
    expect(page.stackSection.items.find((t: { slug: string }) => t.slug === 'nextjs')).toMatchObject({
      layer: 'Framework',
      summary: 'Fast pages.',
      whyUsed: 'For SEO.',
      compareNote: null,
      alternatives: ['Remix'],
    });
    const catalog = (await ok(adminReq(writer, 'GET', `/work-technologies/${c.nextjs}`))).data;
    expect(catalog).toMatchObject({ layer: 'Platform', alternatives: ['WordPress themes', 'Gatsby'] });

    // reordered by id only: the text written here stays
    await ok(patch({ platformIds: [c.nextjs, c.aws] }));
    expect((await pageOf()).stackSection.items[0]).toMatchObject({
      slug: 'nextjs',
      layer: 'Framework',
      alternatives: ['Remix'],
    });

    const bad = await patch({
      stackTitle: '',
      platforms: [{ technologyId: c.nextjs, whyUsed: 'x'.repeat(5001), alternatives: ['A', 'a'] }],
    });
    expect(bad.status).toBe(400);
    expect(await fieldsOf(bad)).toEqual(
      expect.arrayContaining(['stackTitle', 'platforms.0.whyUsed', 'platforms.0.alternatives']),
    );
    expect((await patch({ platformIds: [c.aws], platforms: [] })).status).toBe(400);

    await ok(patch({ stackTitleAccent: 'and why', platforms: start.map(entry) }));
    expect((await getWork()).platforms).toEqual(start);
  });

  it('the hero brings the top of the page and the facts grid together, from the other tabs', async () => {
    const pageOf = async () => (await (await publicGet('/work/qa-villas', KEY_MAIN)).json()).data;
    const { heroSection: hero } = await pageOf();
    expect(hero).toMatchObject({
      title: 'QA Villas',
      tagline: 'Luxury villas',
      // written from the stack and the first feature until the admin writes one
      text: 'Built with AWS, Next.js and React, featuring property listings.',
      caseStudy: null,
      liveSite: { url: 'https://villas.example.com', domain: 'villas.example.com', label: 'Visit Live Site' },
      // no slider images yet: the featured image
      slides: [
        {
          src: 'https://res.cloudinary.com/demo/image/upload/villas.png',
          alt: 'The villas home page',
          caption: null,
        },
      ],
    });
    expect(hero.industries).toEqual([{ slug: 'qa-travel', name: 'QA Travel' }]);
    expect(hero.facts.industries).toEqual({
      label: 'Industries',
      items: [{ slug: 'qa-travel', name: 'QA Travel' }],
      builtFor: { label: 'Built for', text: 'Luxury villas' },
    });
    expect(hero.facts.platforms).toMatchObject({
      label: 'Platforms',
      theme: { label: 'Theme', value: 'Next.js (React)' },
    });
    expect(hero.facts.platforms.items.map((x: { slug: string }) => x.slug)).toEqual(['aws', 'nextjs']);
    expect(hero.facts.size).toEqual({
      label: 'Project size',
      from: { slug: 'large', name: 'Large' },
      to: { slug: 'enterprise', name: 'Enterprise' },
      scale: ['one_page', 'small', 'medium', 'large', 'enterprise'].map((slug) =>
        expect.objectContaining({ slug }),
      ),
    });
    // built with: the stack's tools, then every plugin of the cards, each once
    expect(hero.facts.builtWith).toMatchObject({ label: 'Built with', total: 5, seeAllLabel: 'See all' });
    expect(
      hero.facts.builtWith.items.map((x: { slug: string; kind: string }) => `${x.kind}:${x.slug}`),
    ).toEqual([
      'technology:react',
      'technology:tailwind-css',
      'plugin:awin',
      'plugin:cookieyes',
      'plugin:igodigital',
    ]);
    expect(hero.facts.features.items.map((x: { slug: string }) => x.slug)).toEqual([
      'property-listings',
      'a-b-testing',
    ]);

    await ok(
      patch({
        heroText: 'Built for villa holidays.',
        heroPlatformNote: 'Runs on AWS.',
        heroSeeAllLabel: 'View all',
        gallery: [{ src: '/images/work/villas-1.png', alt: 'Home' }],
      }),
    );
    const after = (await pageOf()).heroSection;
    expect(after.text).toBe('Built for villa holidays.');
    expect(after.facts.platforms.note).toBe('Runs on AWS.');
    expect(after.facts.builtWith.seeAllLabel).toBe('View all');
    expect(after.slides).toEqual([{ src: '/images/work/villas-1.png', alt: 'Home', caption: null }]);
    const bad = await patch({ heroLiveLabel: '', heroText: 'x'.repeat(501) });
    expect(await fieldsOf(bad)).toEqual(expect.arrayContaining(['heroLiveLabel', 'heroText']));
    await ok(patch({ heroText: '', heroPlatformNote: '', heroSeeAllLabel: 'See all', gallery: [] }));
  });

  it('project sizes are a catalog: renamed and reordered for every project, deleted only when unused', async () => {
    const list = async () => (await ok(adminReq(writer, 'GET', '/work-sizes'))).data;
    const before = await list();
    expect(before.map((s: { slug: string }) => s.slug)).toEqual([
      'one_page',
      'small',
      'medium',
      'large',
      'enterprise',
    ]);
    expect(before.find((s: { slug: string }) => s.slug === 'large').workCount).toBe(1);
    const added = (await ok(adminReq(writer, 'POST', '/work-sizes', { slug: 'qa-huge', name: 'Huge' }), 201))
      .data;
    await ok(adminReq(writer, 'PATCH', `/work-sizes/${c['size:large']}`, { name: 'Big' }));
    const size = async () =>
      (await (await publicGet('/work/qa-villas', KEY_MAIN)).json()).data.heroSection.facts.size;
    expect((await size()).from).toEqual({ slug: 'large', name: 'Big' });
    expect((await size()).scale.at(-1)).toEqual({ slug: 'qa-huge', name: 'Huge' });
    // in use: not deleted
    expect((await adminReq(writer, 'DELETE', `/work-sizes/${c['size:large']}`)).status).toBe(409);
    expect((await adminReq(writer, 'POST', '/work-sizes', { slug: 'Not a slug', name: '' })).status).toBe(
      400,
    );
    await ok(adminReq(writer, 'DELETE', `/work-sizes/${added.id}`));
    await ok(adminReq(writer, 'PATCH', `/work-sizes/${c['size:large']}`, { name: 'Large' }));
    // a lead manager cannot touch the catalog
    const leads = await loginAs('leads@exprovia.test');
    expect((await adminReq(leads, 'GET', '/work-sizes')).status).toBe(403);
  });

  it('the overview starts written out; its button links to the picked case study where it is live', async () => {
    const pageOf = async () => (await (await publicGet('/work/qa-villas', KEY_MAIN)).json()).data;
    expect((await pageOf()).overviewSection).toEqual({
      eyebrow: 'Project overview',
      title: 'What I did on',
      titleAccent: 'this project',
      text: 'On QA Villas, I took the project from the first call to launch: the plan, the design, the build and the handover.',
      caseStudy: null,
      scope: { label: 'Project scope', linkLabel: 'See how it came together' },
    });

    // a case study that is live on this site
    const live = (await (await publicGet('/case-studies', KEY_MAIN)).json()).data[0];
    const [cs] = await db
      .select({ id: caseStudies.id })
      .from(caseStudies)
      .where(eq(caseStudies.slug, live.slug));
    await ok(patch({ overviewCaseStudyId: cs!.id, overviewCaseStudyLabel: 'Read it' }));
    expect((await pageOf()).overviewSection.caseStudy).toEqual({ slug: live.slug, label: 'Read it' });
    expect((await getWork()).overviewCaseStudyId).toBe(cs!.id);
    // a change to that case study refreshes this page too
    expect((await Revalidation.collect('CASE_STUDY', cs!.id)).tags).toContain('work:qa-villas');

    const bad = await patch({
      overviewText: '',
      overviewCaseStudyId: '6f1c9a4e-2b7d-4c1a-9e3f-1a2b3c4d5e6f',
    });
    expect(bad.status).toBe(400);
    expect(await fieldsOf(bad)).toContain('overviewText');
    expect(
      await fieldsOf(await patch({ overviewCaseStudyId: '6f1c9a4e-2b7d-4c1a-9e3f-1a2b3c4d5e6f' })),
    ).toContain('overviewCaseStudyId');

    await ok(patch({ overviewCaseStudyId: '', overviewCaseStudyLabel: 'Read the full case study' }));
    expect((await pageOf()).overviewSection.caseStudy).toBeNull();
  });

  it('the workflow section starts with the usual steps written out, and every step can be changed', async () => {
    const pageOf = async () => (await (await publicGet('/work/qa-villas', KEY_MAIN)).json()).data;
    const start = (await pageOf()).workflowSection;
    expect(start).toMatchObject({
      eyebrow: 'Project workflow',
      title: 'From the first call',
      titleAccent: 'to launch',
      intro:
        'How QA Villas came together, step by step: every stage from the first conversation to the handover.',
    });
    expect(start.steps).toHaveLength(12);
    expect(start.steps[0]).toEqual({
      icon: 'LuMessageCircle',
      title: 'Enquiry & discovery',
      description: expect.any(String),
    });
    expect((await getWork()).workflowSteps).toEqual(start.steps);

    await ok(
      patch({
        workflowTitle: 'From brief',
        workflowSteps: [
          { icon: 'LuRocket', title: 'Launch', description: 'Went live.' },
          { icon: '', title: 'Support', description: '' },
        ],
      }),
    );
    const page = await pageOf();
    expect(page.workflowSection.title).toBe('From brief');
    expect(page.workflowSection.steps).toEqual([
      { icon: 'LuRocket', title: 'Launch', description: 'Went live.' },
      { icon: null, title: 'Support', description: null },
    ]);

    const bad = await patch({
      workflowIntro: '',
      workflowSteps: [{ icon: 'NotAnIcon', title: '' }],
    });
    expect(bad.status).toBe(400);
    expect(await fieldsOf(bad)).toEqual(
      expect.arrayContaining(['workflowIntro', 'workflowSteps.0.icon', 'workflowSteps.0.title']),
    );
    await ok(patch({ workflowTitle: 'From the first call', workflowSteps: start.steps }));
  });

  it('the plugins section heading starts written out, naming the project', async () => {
    const pageOf = async () => (await (await publicGet('/work/qa-villas', KEY_MAIN)).json()).data;
    expect((await pageOf()).pluginSection).toMatchObject({
      eyebrow: 'Plugins & integrations',
      title: 'What each tool does on',
      titleAccent: 'QA Villas',
      intro:
        'Every tool on the site, in the order a visitor meets them: from the pages they see to what keeps the site measured, fast and safe.',
    });
    await ok(patch({ pluginsTitle: 'The tools behind', pluginsTitleAccent: '', pluginsIntro: 'Six tools.' }));
    expect((await pageOf()).pluginSection).toMatchObject({
      eyebrow: 'Plugins & integrations',
      title: 'The tools behind',
      titleAccent: null,
      intro: 'Six tools.',
    });
    const bad = await patch({ pluginsEyebrow: '', pluginsIntro: '' });
    expect(bad.status).toBe(400);
    expect(await fieldsOf(bad)).toEqual(expect.arrayContaining(['pluginsEyebrow', 'pluginsIntro']));
  });

  it('the FAQ section starts written out, and every word can be changed', async () => {
    const pageOf = async () => (await (await publicGet('/work/qa-villas', KEY_MAIN)).json()).data;
    // a new project has the whole section filled in, its intro naming the project
    expect((await getWork()).faqIntro).toBe('Quick answers on how QA Villas was built and what it includes.');
    expect((await pageOf()).faqSection).toMatchObject({
      eyebrow: 'Project FAQ',
      title: 'Questions about',
      titleAccent: 'this project',
      intro: 'Quick answers on how QA Villas was built and what it includes.',
      cta: {
        avatar: null,
        title: 'Still have questions?',
        text: "Can't find your answer? Ask me directly.",
        button: { label: 'Ask me anything', href: '#contact' },
        link: { label: 'View all FAQs', href: '/faq' },
      },
    });
    await ok(
      patch({
        faqEyebrow: 'Good to know',
        faqTitleAccent: '',
        faqIntro: 'All about the villas.',
        faqCtaAvatarSrc: '/images/me.png',
        faqCtaAvatarAlt: 'My photo',
        faqCtaButtonHref: 'https://example.com/contact',
        faqCtaLinkHref: '',
      }),
    );
    expect((await pageOf()).faqSection).toMatchObject({
      eyebrow: 'Good to know',
      title: 'Questions about',
      titleAccent: null,
      intro: 'All about the villas.',
      cta: {
        avatar: { src: '/images/me.png', alt: 'My photo' },
        button: { label: 'Ask me anything', href: 'https://example.com/contact' },
        link: null,
      },
    });
  });

  it('the FAQ section refuses blanks and bad links, on the field', async () => {
    const bad = await patch({
      faqTitle: '',
      faqIntro: ' ',
      faqCtaButtonHref: 'javascript:alert(1)',
      faqCtaAvatarSrc: 'https://res.cloudinary.com/x/me.png',
      faqCtaAvatarAlt: '',
    });
    expect(bad.status).toBe(400);
    expect(await fieldsOf(bad)).toEqual(
      expect.arrayContaining(['faqTitle', 'faqIntro', 'faqCtaButtonHref', 'faqCtaAvatarAlt']),
    );
  });

  it('a catalog change refreshes the projects that pick it', async () => {
    const target = await Revalidation.collectWorks([workId]);
    expect(target.siteIds).toContain(mainId);
    expect(target.tags).toEqual(expect.arrayContaining(['work', 'work:qa-villas']));
    // still picked: cannot be deleted
    const del = await adminReq(writer, 'DELETE', `/work-technologies/${c.react}`);
    expect(del.status).toBe(409);
    // a stage in the list only starts a card: changing it leaves the project's cards as written
    const [stage] = await db
      .select({ id: workIntegrationGroups.id, name: workIntegrationGroups.name })
      .from(workIntegrationGroups)
      .where(eq(workIntegrationGroups.slug, 'security-privacy'));
    await ok(adminReq(writer, 'PATCH', `/work-integration-groups/${stage!.id}`, { name: 'QA Safety' }));
    const page = (await (await publicGet('/work/qa-villas', KEY_MAIN)).json()).data;
    expect(page.pluginSection.groups.map((g: { name: string }) => g.name)).toContain('Security & privacy');
    await ok(adminReq(writer, 'PATCH', `/work-integration-groups/${stage!.id}`, { name: stage!.name }));
  });

  it('industries: renaming keeps the status and position', async () => {
    const res = await adminReq(writer, 'PATCH', `/work-categories/${industryId}`, { name: 'QA Trips' });
    expect(res.status).toBe(200);
    const { data } = await (await adminReq(writer, 'GET', `/work-categories/${industryId}`)).json();
    expect(data).toMatchObject({ name: 'QA Trips', status: 'published' });
    expect((await adminReq(writer, 'PATCH', `/work-categories/${industryId}`, {})).status).toBe(400);
  });
});
