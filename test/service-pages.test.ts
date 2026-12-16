import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../src/config/db';
import { contentSiteMappings, serviceCategories, services, sites } from '../src/db/schema';
import { aiChatbots as page } from './fixtures/aiChatbots.page';
import { KEY_MAIN, KEY_P1, adminReq, categoryId, loginAs, publicGet } from './helpers';

/**
 * null, "" and [] mean "not provided" to the website (servicePage.schema.ts), so they compare equal
 * to a missing key. Everything else must match exactly.
 */
function normalize(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(normalize);
  if (v && typeof v === 'object')
    return Object.fromEntries(
      Object.entries(v)
        .filter(([, x]) => x !== null && x !== undefined && x !== '' && !(Array.isArray(x) && !x.length))
        .map(([k, x]) => [k, normalize(x)]),
    );
  return v;
}

const body = async (path: string, key?: string) => (await publicGet(path, key)).json();
const expectOk = async (res: Response | Promise<Response>, status = 200) => {
  const r = await res;
  if (r.status !== status) throw new Error(`${r.status}: ${JSON.stringify(await r.json())}`);
  return r.json();
};

describe('service page contract: the website mock goes in through the tabs and comes back unchanged', () => {
  let writer: string;
  let admin: string;
  let id: string;
  let mainSiteId: string;

  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
    admin = await loginAs('admin@exprovia.test');
    const [main] = await db.select({ id: sites.id }).from(sites).where(eq(sites.slug, 'exprovia-main'));
    mainSiteId = main!.id;
  });
  afterAll(async () => {
    await db.delete(services).where(eq(services.slug, page.slug)); // lists cascade
  });

  it('saves every tab', async () => {
    const created = await expectOk(
      adminReq(writer, 'POST', '/services', {
        slug: page.slug,
        title: page.name,
        shortDescription: 'Custom chatbots that answer from your own content.',
        categoryId: await categoryId('ai-agents'),
        cardPoints: ['Knowledge-grounded answers', 'Human handoff', 'Works in your tools'],
      }),
      201,
    );
    id = created.data.id;
    const tab = (path: string, data: unknown) =>
      expectOk(adminReq(writer, 'PUT', `/services/${id}${path}`, data));

    // main fields: SEO, CTA, hero, proof
    await expectOk(
      adminReq(writer, 'PATCH', `/services/${id}`, {
        metaTitle: page.title,
        metaDescription: page.description,
        ctaLabel: page.cta.label,
        ctaHref: page.cta.href,
        heroEyebrow: page.hero.eyebrow,
        heroHeading: page.hero.heading,
        heroIntro: page.hero.intro,
        heroPrimaryLabel: page.hero.primary.label,
        heroPrimaryHref: page.hero.primary.href,
        heroSecondaryLabel: page.hero.secondary.label,
        heroSecondaryHref: page.hero.secondary.href,
        heroHighlights: page.hero.highlights,
        proofEnabled: true,
        proofEyebrow: page.proof.eyebrow,
        proofHeading: page.proof.heading,
        proofDescription: page.proof.description,
        proofPoints: page.proof.points,
        proofLinkLabel: page.proof.link.label,
        proofLinkHref: page.proof.link.href,
      }),
    );

    // section headings
    const head = (s: { eyebrow?: string; heading?: string; intro?: string }) => ({
      eyebrow: s.eyebrow,
      heading: s.heading,
      intro: s.intro,
    });
    await tab('/sections/problems', { ...head(page.problems), labels: page.problems.labels });
    await tab('/sections/use_cases', head(page.useCases));
    await tab('/sections/features', head(page.features));
    await tab('/sections/architecture', { ...head(page.architecture), note: page.architecture.note });
    await tab('/sections/integrations', {
      ...head(page.integrations),
      note: page.integrations.note,
      custom: page.integrations.custom,
    });
    await tab('/sections/process', head(page.process));
    await tab('/sections/engagements', { ...head(page.engagements), note: page.engagements.note });
    await tab('/sections/trust', head(page.trust));
    await tab('/sections/faq', head(page.faq as { eyebrow?: string }));

    // lists
    await tab('/facts', { items: page.facts });
    await tab('/problems', { items: page.problems.items });
    await tab('/cards/use_cases', { items: page.useCases.items });
    await tab('/cards/features', { items: page.features.items });
    await tab('/cards/trust', { items: page.trust.items });
    await tab('/stages', { items: page.architecture.stages });
    await tab('/integrations', { items: page.integrations.groups });
    await tab('/process-steps', { items: page.process.steps });
    await tab('/plans', { items: page.engagements.plans });
    await tab('/faqs', { items: page.faq.items });
    await tab('/chat-scenarios', { items: page.chatScenarios });
    await tab('/extra-sections', { items: page.extraSections });
  });

  it('the editor view gives back what was saved, in order', async () => {
    const { data } = await expectOk(adminReq(writer, 'GET', `/services/${id}`));
    expect(data.faqs).toEqual(page.faq.items);
    expect(data.sections.problems.labels).toEqual(page.problems.labels);
    expect(normalize(data.chatScenarios)).toEqual(normalize(page.chatScenarios));
  });

  it('is not on the website until the service and its page are published and mapped', async () => {
    await expectOk(
      adminReq(admin, 'POST', '/mappings', { siteId: mainSiteId, entityType: 'SERVICE', entityId: id }),
      201,
    );
    expect((await publicGet(`/service-pages/${page.slug}`, KEY_MAIN)).status).toBe(404); // draft
    await expectOk(adminReq(writer, 'POST', `/services/${id}/publish`));
    expect((await publicGet(`/service-pages/${page.slug}`, KEY_MAIN)).status).toBe(404); // page not published
    await expectOk(adminReq(writer, 'POST', `/services/${id}/page/publish`));
    expect((await publicGet(`/service-pages/${page.slug}`, KEY_MAIN)).status).toBe(200);
  });

  it('the public page equals the website mock', async () => {
    const res = await body(`/service-pages/${page.slug}`, KEY_MAIN);
    expect(res.success).toBe(true);
    expect(normalize(res.data)).toEqual(normalize(page));
    // the preview the editor shows is the same page
    const preview = await expectOk(adminReq(writer, 'GET', `/services/${id}/preview`));
    expect(normalize(preview.data)).toEqual(normalize(page));
  });

  it('hero media: a picture fills imageUrl and imageAlt (and image), a video videoUrl and videoAlt', async () => {
    const hero = async () => (await body(`/service-pages/${page.slug}`, KEY_MAIN)).data.hero;
    const pic = 'https://res.cloudinary.com/demo/image/upload/v1/hero.webp';
    const mp4 = 'https://res.cloudinary.com/demo/video/upload/v1/hero.mp4';
    const cover = 'https://res.cloudinary.com/demo/image/upload/v1/cover.webp';

    // nothing chosen: every key there, all null; no image
    let h = await hero();
    expect(h).toMatchObject({
      imageUrl: null,
      imageAlt: null,
      videoUrl: null,
      videoAlt: null,
      videoPoster: null,
    });
    expect(h.image).toBeUndefined();

    // a picture with its own alt
    await expectOk(
      adminReq(writer, 'PATCH', `/services/${id}`, {
        heroMediaType: 'image',
        heroMediaUrl: pic,
        heroMediaAlt: 'A chatbot answering a customer',
      }),
    );
    h = await hero();
    expect(h).toMatchObject({
      imageUrl: pic,
      imageAlt: 'A chatbot answering a customer',
      videoUrl: null,
      videoAlt: null,
      videoPoster: null,
      image: { src: pic, alt: 'A chatbot answering a customer' },
    });

    // a video with no alt: the alt is the hero heading; its cover picture comes along
    await expectOk(
      adminReq(writer, 'PATCH', `/services/${id}`, {
        heroMediaType: 'video',
        heroMediaUrl: mp4,
        heroMediaAlt: '',
        heroMediaPoster: cover,
      }),
    );
    h = await hero();
    expect(h).toMatchObject({
      imageUrl: null,
      imageAlt: null,
      videoUrl: mp4,
      videoAlt: page.hero.heading,
      videoPoster: cover,
    });
    expect(h.image).toBeUndefined();

    // the editor gets its alt back; a too long alt or a type without a link is 400
    const { data } = await expectOk(adminReq(writer, 'GET', `/services/${id}`));
    expect(data.heroMediaAlt).toBeNull();
    const tooLong = await adminReq(writer, 'PATCH', `/services/${id}`, { heroMediaAlt: 'x'.repeat(256) });
    expect(tooLong.status).toBe(400);
    const noLink = await adminReq(writer, 'PATCH', `/services/${id}`, {
      heroMediaType: 'image',
      heroMediaUrl: null,
    });
    expect(noLink.status).toBe(400);

    // back to none: the page is the mock again
    await expectOk(
      adminReq(writer, 'PATCH', `/services/${id}`, {
        heroMediaType: null,
        heroMediaUrl: null,
        heroMediaPoster: null,
      }),
    );
    expect(normalize((await body(`/service-pages/${page.slug}`, KEY_MAIN)).data)).toEqual(normalize(page));
  });

  it('is in the page index with its name and last change', async () => {
    const res = await body('/service-pages', KEY_MAIN);
    const row = res.data.find((p: { slug: string }) => p.slug === page.slug);
    expect(row).toEqual({ slug: page.slug, name: page.name, updatedAt: expect.any(String) });
    expect(new Date(row.updatedAt).toISOString()).toBe(row.updatedAt);
  });

  it('a section turned off disappears from the page at once', async () => {
    await body(`/service-pages/${page.slug}`, KEY_MAIN); // cached
    await expectOk(
      adminReq(writer, 'PUT', `/services/${id}/sections/trust`, {
        enabled: false,
        heading: page.trust.heading,
      }),
    );
    const res = await body(`/service-pages/${page.slug}`, KEY_MAIN);
    expect(res.data.trust).toBeUndefined();
    expect(res.data.features).toBeDefined();
    await expectOk(
      adminReq(writer, 'PUT', `/services/${id}/sections/trust`, { heading: page.trust.heading }),
    );
  });

  it('another site cannot open it', async () => {
    expect((await publicGet(`/service-pages/${page.slug}`, KEY_P1)).status).toBe(403);
    const list = await body('/service-pages', KEY_P1);
    expect(list.data.map((p: { slug: string }) => p.slug)).not.toContain(page.slug);
  });

  it('page unpublished: 404, but the card stays with pagePublished false', async () => {
    await expectOk(adminReq(writer, 'POST', `/services/${id}/page/unpublish`));
    expect((await publicGet(`/service-pages/${page.slug}`, KEY_MAIN)).status).toBe(404);
    const cats = await body('/service-categories', KEY_MAIN);
    const agents = cats.data.find((c: { slug: string }) => c.slug === 'ai-agents');
    expect(agents.services.find((s: { slug: string }) => s.slug === page.slug)).toMatchObject({
      title: page.name,
      pagePublished: false,
      cardPoints: ['Knowledge-grounded answers', 'Human handoff', 'Works in your tools'],
    });
  });
});

describe('tab input rules', () => {
  let writer: string;
  let id: string;
  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
    const res = await adminReq(writer, 'POST', '/services', {
      slug: 'qa-tabs',
      title: 'QA Tabs',
      shortDescription: 'Service for tab input tests.',
      categoryId: await categoryId(),
    });
    id = (await res.json()).data.id;
  });
  afterAll(async () => {
    await db.delete(services).where(eq(services.id, id));
  });

  const put = (path: string, data: unknown) => adminReq(writer, 'PUT', `/services/${id}${path}`, data);
  const status = async (res: Response | Promise<Response>) => (await res).status;

  it('links: only #anchor, /path or https://, and label with href', async () => {
    expect(
      await status(adminReq(writer, 'PATCH', `/services/${id}`, { ctaHref: 'javascript:alert(1)' })),
    ).toBe(400);
    expect(await status(adminReq(writer, 'PATCH', `/services/${id}`, { ctaHref: '//evil.example' }))).toBe(
      400,
    );
    expect(await status(adminReq(writer, 'PATCH', `/services/${id}`, { heroPrimaryLabel: 'Talk' }))).toBe(
      400,
    );
    expect(
      await status(
        adminReq(writer, 'PATCH', `/services/${id}`, {
          heroPrimaryLabel: 'Talk',
          heroPrimaryHref: '#contact',
        }),
      ),
    ).toBe(200);
  });

  it('"" clears an optional field', async () => {
    const res = await adminReq(writer, 'PATCH', `/services/${id}`, { heroEyebrow: 'x' });
    expect((await res.json()).data.heroEyebrow).toBe('x');
    const cleared = await adminReq(writer, 'PATCH', `/services/${id}`, { heroEyebrow: '' });
    expect((await cleared.json()).data.heroEyebrow).toBeNull();
  });

  it('one featured plan at most', async () => {
    const plan = (name: string) => ({ name, price: 'From $1', featured: true });
    expect(await status(put('/plans', { items: [plan('a'), plan('b')] }))).toBe(400);
    expect(await status(put('/plans', { items: [plan('a'), { name: 'b', price: '2' }] }))).toBe(200);
  });

  it('weeks: two positive numbers, start not after end', async () => {
    const step = (weeks: unknown) => ({
      items: [{ title: 't', icon: 'LuCode', timing: 'w', weeks, description: 'd' }],
    });
    expect(await status(put('/process-steps', step([3, 2])))).toBe(400);
    expect(await status(put('/process-steps', step([0, 2])))).toBe(400);
    expect(await status(put('/process-steps', step([1, 2])))).toBe(200);
  });

  it('unknown icon, reserved or repeated extra section id, repeated chat id → 400', async () => {
    expect(await status(put('/facts', { items: [{ value: '1', label: 'x' }] }))).toBe(200);
    // old enum names and made-up names are not Lucide icons
    for (const icon of ['rocket', 'chat', 'LuNotAnIcon', 'luShoppingCart']) {
      expect(await status(put('/cards/features', { items: [{ icon, title: 't', description: 'd' }] }))).toBe(
        400,
      );
    }
    const extra = (xid: string) => ({ id: xid, type: 'checklist', heading: 'h', items: ['a'] });
    expect(await status(put('/extra-sections', { items: [extra('faq')] }))).toBe(400);
    expect(await status(put('/extra-sections', { items: [extra('a'), extra('a')] }))).toBe(400);
    const sc = { id: 'x', label: 'l', outcome: 'o', messages: [] };
    expect(await status(put('/chat-scenarios', { items: [sc, sc] }))).toBe(400);
  });

  it('a field on the wrong section → 400', async () => {
    expect(await status(put('/sections/faq', { labels: { before: 'a', after: 'b' } }))).toBe(400);
    expect(
      await status(
        put('/cards/features', {
          items: [{ icon: 'LuBookOpen', title: 't', description: 'd', examples: ['x'] }],
        }),
      ),
    ).toBe(400);
  });

  it('a page with no section cannot be published', async () => {
    const res = await adminReq(writer, 'POST', `/services/${id}/page/publish`);
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe('PAGE_EMPTY');
  });

  it('saving a list replaces it, in the order sent', async () => {
    await put('/faqs', {
      items: [
        { question: 'A?', answer: 'a' },
        { question: 'B?', answer: 'b' },
      ],
    });
    await put('/faqs', { items: [{ question: 'B?', answer: 'b' }] });
    const { data } = await (await adminReq(writer, 'GET', `/services/${id}`)).json();
    expect(data.faqs).toEqual([{ question: 'B?', answer: 'b' }]);
  });

  it('404 for a missing service, 403 for a lead manager', async () => {
    const missing = '00000000-0000-4000-8000-000000000000';
    expect(await status(adminReq(writer, 'PUT', `/services/${missing}/faqs`, { items: [] }))).toBe(404);
    const leads = await loginAs('leads@exprovia.test');
    expect(await status(adminReq(leads, 'PUT', `/services/${id}/faqs`, { items: [] }))).toBe(403);
    expect(await status(adminReq(leads, 'GET', '/service-categories'))).toBe(403);
  });
});

describe('service categories', () => {
  let writer: string;
  const created: string[] = [];
  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
  });
  afterAll(async () => {
    for (const cid of created) await db.delete(serviceCategories).where(eq(serviceCategories.id, cid));
  });

  const newCategory = {
    slug: 'qa-category',
    name: 'QA Category',
    tagline: 'A tagline.',
    description: 'Block text.',
    cardDescription: 'Home card text.',
    tags: ['One'],
    icon: 'LuMessageCircle',
    color: '#5b3df5',
    imageUrl: 'https://cdn.example.com/agents.png',
  };

  it('lists the 6 categories in order, with their service counts', async () => {
    const { data } = await (await adminReq(writer, 'GET', '/service-categories')).json();
    expect(data.slice(0, 6).map((c: { slug: string }) => c.slug)).toEqual([
      'ai-agents',
      'ai-web-product',
      'ai-commerce',
      'ai-integration-data',
      'ai-growth-search',
      'ai-strategy-ops',
    ]);
    expect(data.find((c: { slug: string }) => c.slug === 'ai-agents').serviceCount).toBeGreaterThan(0);
  });

  it('creates a draft at the end; a repeated slug is 409', async () => {
    const res = await adminReq(writer, 'POST', '/service-categories', newCategory);
    expect(res.status).toBe(201);
    const { data } = await res.json();
    created.push(data.id);
    expect(data).toMatchObject({ status: 'draft', position: 6, color: '#5B3DF5' }); // stored in capitals
    expect((await adminReq(writer, 'POST', '/service-categories', newCategory)).status).toBe(409);
    expect(
      (await adminReq(writer, 'POST', '/service-categories', { ...newCategory, slug: 'x', color: 'red' }))
        .status,
    ).toBe(400);
  });

  it('takes a #rrggbb color and an https picture link, nothing else', async () => {
    const base = { ...newCategory, slug: 'qa-category-bad' };
    const { imageUrl: _, ...noPicture } = base;
    for (const bad of [
      { ...base, color: '#5b3df' },
      { ...base, color: 'rgb(1,2,3)' },
      { ...base, imageUrl: 'http://cdn.example.com/a.png' },
      { ...base, imageUrl: '' },
      noPicture,
    ])
      expect((await adminReq(writer, 'POST', '/service-categories', bad)).status).toBe(400);
    const res = await adminReq(writer, 'PATCH', `/service-categories/${created[0]}`, {
      color: ' #0b8f6e ',
      imageUrl: 'https://cdn.example.com/new.png',
    });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({
      color: '#0B8F6E',
      imageUrl: 'https://cdn.example.com/new.png',
    });
  });

  it('reorder needs every id once', async () => {
    const { data } = await (await adminReq(writer, 'GET', '/service-categories')).json();
    const ids = data.map((c: { id: string }) => c.id);
    expect((await adminReq(writer, 'PUT', '/service-categories/reorder', { ids: ids.slice(1) })).status).toBe(
      400,
    );
    const moved = [ids.at(-1), ...ids.slice(0, -1)];
    expect((await adminReq(writer, 'PUT', '/service-categories/reorder', { ids: moved })).status).toBe(200);
    const after = await (await adminReq(writer, 'GET', '/service-categories')).json();
    expect(after.data[0].slug).toBe('qa-category');
    await adminReq(writer, 'PUT', '/service-categories/reorder', { ids }); // put back
  });

  it('a category with services cannot be deleted; an empty one can', async () => {
    const res = await adminReq(writer, 'DELETE', `/service-categories/${await categoryId('ai-agents')}`);
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('CATEGORY_IN_USE');
    expect((await adminReq(writer, 'DELETE', `/service-categories/${created[0]}`)).status).toBe(200);
  });
});

describe('public service categories', () => {
  it('needs a site key, like every public route', async () => {
    for (const path of [
      '/service-categories',
      '/service-categories/menu',
      '/service-pages',
      '/service-pages/ai-chatbots',
    ]) {
      expect((await publicGet(path)).status).toBe(401);
      expect((await publicGet(path, 'exp_live_wrong')).status).toBe(403);
    }
    expect((await publicGet('/service-pages/Bad%20Slug', KEY_MAIN)).status).toBe(400);
  });

  it('shows only published categories with services this site shows, in order', async () => {
    const main = await body('/service-categories', KEY_MAIN);
    const slugs = main.data.map((c: { slug: string }) => c.slug);
    // seed: ai-automation → ai-agents, custom-software → ai-web-product, cloud-architecture → ai-integration-data
    expect(slugs).toEqual(['ai-agents', 'ai-web-product', 'ai-integration-data']);
    expect(main.data[1]).toMatchObject({
      name: 'AI Web & Product',
      color: '#E85F2A', // was secondary (orange) before the color picker
      imageUrl: null,
      services: [expect.objectContaining({ slug: 'custom-software', pagePublished: false })],
    });
  });

  it('another site gets only its own services', async () => {
    const p1 = await body('/service-categories', KEY_P1);
    expect(
      p1.data.map((c: { slug: string; services: { slug: string }[] }) => [
        c.slug,
        c.services.map((s) => s.slug),
      ]),
    ).toEqual([['ai-web-product', ['custom-software']]]);
    expect((await body('/service-categories', 'exp_dev_portfolio-2')).data).toEqual([]);
  });

  it('the menu index gets short fields, names, slugs and hasPage, in the same order as the full list', async () => {
    const full = await body('/service-categories', KEY_MAIN);
    const menu = await body('/service-categories/menu', KEY_MAIN);
    expect(menu.success).toBe(true);
    // same main services and sub-services, same order
    type Full = {
      slug: string;
      name: string;
      tagline: string;
      description: string;
      tags: string[];
      icon: string;
      color: string;
      imageUrl: string | null;
      services: { slug: string; title: string; pagePublished: boolean }[];
    };
    expect(menu.data).toEqual(
      full.data.map((c: Full) => ({
        name: c.name,
        slug: c.slug,
        tagline: c.tagline,
        description: c.description,
        tags: c.tags,
        icon: c.icon,
        color: c.color,
        imageUrl: c.imageUrl,
        services: c.services.map((s) => ({ name: s.title, slug: s.slug, hasPage: s.pagePublished })),
      })),
    );
    // nothing else: no card texts, and only the names of the services
    for (const c of menu.data) {
      expect(Object.keys(c).sort()).toEqual([
        'color',
        'description',
        'icon',
        'imageUrl',
        'name',
        'services',
        'slug',
        'tagline',
        'tags',
      ]);
      for (const s of c.services) expect(Object.keys(s).sort()).toEqual(['hasPage', 'name', 'slug']);
    }
    expect(menu.data[1]).toMatchObject({
      name: 'AI Web & Product',
      slug: 'ai-web-product',
      services: [expect.objectContaining({ slug: 'custom-software', hasPage: false })],
    });
    // another site: only its own
    const p1 = await body('/service-categories/menu', KEY_P1);
    expect(p1.data.map((c: { slug: string }) => c.slug)).toEqual(['ai-web-product']);
    expect((await body('/service-categories/menu', 'exp_dev_portfolio-2')).data).toEqual([]);
  });

  it('a draft category or a draft service leaves the list at once', async () => {
    const writer = await loginAs('writer@exprovia.test');
    const web = await categoryId('ai-web-product');
    await body('/service-categories', KEY_P1); // cached
    await body('/service-categories/menu', KEY_P1); // cached too
    // its website rows as the seed has them: a draft gives up Featured on every website
    const rows = await db
      .select({ id: contentSiteMappings.id, isFeatured: contentSiteMappings.isFeatured })
      .from(contentSiteMappings)
      .where(
        and(eq(contentSiteMappings.entityType, 'SERVICE_CATEGORY'), eq(contentSiteMappings.entityId, web)),
      );
    expect(rows.some((r) => r.isFeatured)).toBe(true);
    await adminReq(writer, 'PATCH', `/service-categories/${web}`, { status: 'draft' });
    expect((await body('/service-categories', KEY_P1)).data).toEqual([]);
    expect((await body('/service-categories/menu', KEY_P1)).data).toEqual([]);
    const off = await db
      .select({ isFeatured: contentSiteMappings.isFeatured })
      .from(contentSiteMappings)
      .where(
        inArray(
          contentSiteMappings.id,
          rows.map((r) => r.id),
        ),
      );
    expect(off.every((r) => !r.isFeatured)).toBe(true);
    await adminReq(writer, 'PATCH', `/service-categories/${web}`, { status: 'published' });
    // live again, but not featured by itself: the seed's flags back for the tests after this one
    for (const r of rows)
      await db
        .update(contentSiteMappings)
        .set({ isFeatured: r.isFeatured })
        .where(eq(contentSiteMappings.id, r.id));

    const [svc] = await db
      .select({ id: services.id })
      .from(services)
      .where(eq(services.slug, 'custom-software'));
    await adminReq(writer, 'POST', `/services/${svc!.id}/unpublish`);
    expect((await body('/service-categories', KEY_P1)).data).toEqual([]);
    expect((await publicGet('/services/custom-software', KEY_P1)).status).toBe(404);
    await adminReq(writer, 'POST', `/services/${svc!.id}/publish`);
    expect((await body('/service-categories', KEY_P1)).data).toHaveLength(1);
  });
});
