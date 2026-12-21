import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, eq, inArray, like, sql } from 'drizzle-orm';
import { db } from '../src/config/db';
import { caseStudies, contentSiteMappings as m, sites } from '../src/db/schema';
import { CASE_STUDY_SEED_DIR } from '../src/db/seedCaseStudies';
import { cache } from '../src/services/cache.service';
import { Revalidation } from '../src/services/revalidation.service';
import { publicCaseStudiesQuery } from '../src/validators/caseStudy.validator';
import { caseStudyPageSchema } from './fixtures/caseStudyPage.schema';
import { KEY_MAIN, KEY_P1, adminReq, loginAs, publicGet } from './helpers';

/** Every test case study's slug starts with this, so afterAll can remove them all */
const PREFIX = 'zz-cs-';
const COVER = 'https://res.cloudinary.com/demo/image/upload/case-cover.webp';

let writer = '';
let mainId = '';
let p1Id = '';

const json = async (res: Response | Promise<Response>) => (await res).json();
async function expectOk(res: Response | Promise<Response>) {
  const r = await res;
  if (r.status >= 300) throw new Error(`${r.status}: ${await r.text()}`);
  return r;
}

/** Every one of the 17 block types once, written the way the API sends them back (null = not given) */
const ALL_BLOCKS = [
  { type: 'facts', layout: 'cards', items: [{ label: 'Who', detail: 'Support agents' }] },
  {
    type: 'table',
    caption: 'Priorities',
    columns: ['Item', 'Priority', 'Status'],
    rows: [
      ['Order lookup', 'P0', 'Passed'],
      ['Refunds', 'P1', 'Pending'],
    ],
    badgeColumns: ['Priority'],
  },
  { type: 'workflow', label: 'How a question moves', steps: ['Ask', 'Check', 'Answer'] },
  {
    type: 'comparison',
    before: { label: 'Today', steps: ['Email', 'Wait'] },
    after: { label: 'Pilot', steps: ['Chat', 'Done'] },
  },
  {
    type: 'timeline',
    items: [
      { when: 'Weeks 1–2', title: 'Discovery', detail: 'Interviews' },
      { when: null, title: 'Build', detail: 'The first slice' },
    ],
  },
  { type: 'paragraph', text: 'Plain text, no HTML.' },
  {
    type: 'riskMatrix',
    matrixCaption: null,
    registerCaption: 'Register',
    risks: [
      {
        name: 'Wrong answer',
        likelihood: 'Medium',
        impact: 'Critical',
        severity: 'High',
        mitigation: 'Cite sources',
        recovery: 'Hand to a human',
      },
    ],
  },
  {
    type: 'decisions',
    items: [
      {
        title: 'Hosted model',
        problem: 'Speed',
        options: 'Self-host or API',
        approach: 'API',
        rationale: 'Faster to ship',
        tradeoffs: 'Vendor lock-in',
      },
    ],
  },
  {
    type: 'architecture',
    caption: null,
    flow: [
      { kind: 'node', title: 'Website', detail: null, tags: ['Next.js'] },
      {
        kind: 'branches',
        items: [
          { title: 'Orders', detail: 'Woo API', steps: ['Verify', 'Look up'] },
          { title: 'Policies', detail: null, steps: [] },
        ],
      },
      { kind: 'node', title: 'Model', detail: 'LLM', tags: [] },
    ],
  },
  {
    type: 'disclosure',
    summary: 'More detail',
    workflows: [{ label: 'Escalation', steps: ['Flag', 'Assign'] }],
    text: null,
  },
  {
    type: 'chatWireframe',
    caption: 'Wireframe',
    assistantName: 'Vel',
    assistantStatus: null,
    greeting: 'Hi! How can I help?',
    shortcuts: ['Track my order'],
    placeholder: null,
    notes: [{ title: 'Tone', detail: 'Friendly' }],
  },
  {
    type: 'chatDemo',
    title: 'Try it',
    badge: null,
    assistantName: 'Vel',
    scenarios: [
      {
        name: 'Order',
        title: 'Order lookup',
        question: 'Where is my order?',
        answer: 'It ships today.',
        source: 'Orders API',
        steps: ['Verify email', 'Look up'],
      },
    ],
  },
  {
    type: 'adminPreview',
    caption: 'Admin screen',
    panels: [
      {
        title: 'Sources',
        items: [
          { label: 'FAQ', status: 'Synced' },
          { label: 'Orders', status: 'Live' },
        ],
      },
    ],
  },
  {
    type: 'video',
    src: '/videos/demo.mp4',
    poster: 'https://res.cloudinary.com/demo/image/upload/poster.webp',
    label: 'A demo',
    caption: null,
    description: 'Text for the video',
  },
  { type: 'metrics' },
  {
    type: 'distribution',
    caption: 'Outcomes',
    segments: [
      { value: 62, label: 'Answered' },
      { value: 38.5, label: 'Handed over' },
    ],
  },
  { type: 'cta' },
];

const section = (anchor: string, blocks: unknown[], extra: Record<string, unknown> = {}) => ({
  anchor,
  navLabel: anchor,
  title: `Section ${anchor}`,
  intro: null,
  aliases: [],
  blocks,
  ...extra,
});

/** Two phases, three sections; the 17 blocks spread over them, the contact block last */
const ROADMAP = {
  phases: [
    {
      title: 'Discovery',
      summary: 'What we learned',
      imageUrl: 'https://res.cloudinary.com/demo/image/upload/discovery.webp',
      imageAlt: 'The discovery workshop board',
      sections: [
        section('overview', ALL_BLOCKS.slice(0, 6), { aliases: ['summary'] }),
        section('demo', ALL_BLOCKS.slice(6, 12), { intro: 'Try it out' }),
      ],
    },
    { title: 'Support', summary: null, imageUrl: null, imageAlt: null, sections: [section('support', [])] },
    {
      title: 'Delivery',
      summary: null,
      imageUrl: '/images/case-studies/delivery.webp',
      imageAlt: null,
      sections: [section('results', ALL_BLOCKS.slice(12))],
    },
  ],
};

/** A new case study through the admin API: cover, hero, a roadmap; published on the given sites */
async function makeCaseStudy(name: string, opts: { siteIds?: string[]; draft?: boolean } = {}) {
  const res = await adminReq(writer, 'POST', '/case-studies', {
    slug: `${PREFIX}${name}`,
    client: `Client ${name}`,
    headline: `Headline ${name}`,
    summary: `About ${name}`,
  });
  expect(res.status).toBe(201);
  const id: string = (await res.json()).data.id;
  await expectOk(
    adminReq(writer, 'PATCH', `/case-studies/${id}`, {
      coverUrl: COVER,
      coverAlt: 'Cover',
      heroHeadline: `H1 ${name}`,
    }),
  );
  await expectOk(adminReq(writer, 'PUT', `/case-studies/${id}/roadmap`, ROADMAP));
  await expectOk(adminReq(writer, 'PUT', `/case-studies/${id}/sites`, { siteIds: opts.siteIds ?? [mainId] }));
  if (!opts.draft) await expectOk(adminReq(writer, 'POST', `/case-studies/${id}/publish`));
  return id;
}

beforeAll(async () => {
  writer = await loginAs('writer@exprovia.test');
  const rows = await db.select({ id: sites.id, slug: sites.slug }).from(sites);
  mainId = rows.find((s) => s.slug === 'exprovia-main')!.id;
  p1Id = rows.find((s) => s.slug === 'portfolio-1')!.id;
});

afterAll(async () => {
  const rows = await db
    .select({ id: caseStudies.id })
    .from(caseStudies)
    .where(like(caseStudies.slug, `${PREFIX}%`));
  const ids = rows.map((r) => r.id);
  if (ids.length) {
    await db.delete(m).where(and(eq(m.entityType, 'CASE_STUDY'), inArray(m.entityId, ids)));
    await db.delete(caseStudies).where(inArray(caseStudies.id, ids));
  }
});

describe('no jsonb anywhere in case studies', () => {
  it('no case study table has a json or jsonb column', async () => {
    const rows = await db.execute(sql`
      SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name LIKE 'case_stud%'
        AND data_type IN ('jsonb', 'json')`);
    expect([...rows]).toEqual([]);
  });

  it('the case study code never turns a value into a JSON string to save it', () => {
    const files = [
      'src/db/schema/caseStudies.ts',
      'src/routes/admin/caseStudies.route.ts',
      'src/routes/public/caseStudies.route.ts',
      'src/services/caseStudyPage.service.ts',
      'src/services/caseStudyRows.service.ts',
      'src/validators/caseStudy.validator.ts',
    ];
    for (const f of files)
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/JSON\.(stringify|parse)|\bjsonb?\(\s*'/);
  });
});

describe('seed: the website’s six samples', () => {
  it('Velora parses with the website’s contract and matches its mock file', async () => {
    const { data } = await json(publicGet('/case-studies/velora', KEY_MAIN));
    const api = caseStudyPageSchema.safeParse(data);
    expect(api.error?.issues ?? []).toEqual([]);
    const mock = caseStudyPageSchema.parse(
      JSON.parse(readFileSync(join(CASE_STUDY_SEED_DIR, 'velora.json'), 'utf8')),
    );
    expect(api.data).toEqual(mock);
    expect(data.featured).toBe(true);
  });

  it('all six parse with the contract; Velora is first and the only featured one', async () => {
    const { data } = await json(publicGet('/case-studies', KEY_MAIN));
    const seeded = data.filter((x: { slug: string }) => !x.slug.startsWith(PREFIX));
    expect(seeded).toHaveLength(6);
    expect(seeded[0].slug).toBe('velora');
    expect(
      seeded.filter((x: { featured: boolean }) => x.featured).map((x: { slug: string }) => x.slug),
    ).toEqual(['velora']);
    for (const x of seeded) {
      const page = await json(publicGet(`/case-studies/${x.slug}`, KEY_MAIN));
      expect(caseStudyPageSchema.safeParse(page.data).error?.issues ?? [], x.slug).toEqual([]);
    }
  });
});

describe('public list: cursor pagination', () => {
  type Card = { slug: string };
  type Page = { data: Card[]; meta: { nextCursor: string | null; hasMore: boolean } };
  const get = async (query: string): Promise<Page> => {
    const res = await publicGet(`/case-studies${query}`, KEY_MAIN);
    expect(res.status, query).toBe(200);
    return res.json();
  };

  it('without ?limit: a page of 12 (the seed has fewer, so all of them and meta.nextCursor null)', async () => {
    const all = await get('');
    expect(all.data.length).toBeGreaterThanOrEqual(6);
    expect(all.data.length).toBeLessThanOrEqual(12);
    expect(all.meta).toEqual({ nextCursor: null, hasMore: false });
    expect(all).toEqual(await get('?limit=12'));
    expect(publicCaseStudiesQuery.parse({}).limit).toBe(12);
  });

  it('every case study once, in the same order, at any page size', async () => {
    const all = (await get('')).data.map((x) => x.slug);
    for (const size of [1, 2, 4]) {
      const slugs: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const page: Page = await get(`?limit=${size}${cursor ? `&cursor=${cursor}` : ''}`);
        expect(page.data.length).toBeLessThanOrEqual(size);
        slugs.push(...page.data.map((x) => x.slug));
        cursor = page.meta.nextCursor;
        expect(page.meta.hasMore).toBe(cursor !== null);
        pages++;
      } while (cursor && pages < 50);
      expect(slugs, `limit=${size}`).toEqual(all);
      expect(pages).toBe(Math.ceil(all.length / size));
    }
  });

  it('a page keeps the card shape (metrics and all)', async () => {
    const [first] = (await get('?limit=1')).data;
    const [same] = (await get('')).data;
    expect(first).toEqual(same);
  });

  it('a bad limit or cursor is 400 on that field, never a 500', async () => {
    const ID = '00000000-0000-4000-8000-000000000000';
    const cur = (key: unknown[]) => Buffer.from(JSON.stringify(key)).toString('base64url');
    for (const [query, path] of [
      ['limit=0', 'limit'],
      ['limit=101', 'limit'],
      ['limit=abc', 'limit'],
      ['cursor=nope', 'cursor'],
      [`cursor=${cur([1, 'Client', 'not-an-id'])}`, 'cursor'],
      [`cursor=${cur([1e20, 'Client', ID])}`, 'cursor'],
      [`cursor=${cur([1, 'x'.repeat(300), ID])}`, 'cursor'],
    ]) {
      const res = await publicGet(`/case-studies?${query}`, KEY_MAIN);
      expect(res.status, query).toBe(400);
      expect((await res.json()).error.details[0].path, query).toBe(path);
    }
  });
});

describe('public page', () => {
  let id = '';
  beforeAll(async () => {
    id = await makeCaseStudy('all-blocks');
  });

  it('all 17 block types come back as they were saved', async () => {
    const { data } = await json(publicGet(`/case-studies/${PREFIX}all-blocks`, KEY_MAIN));
    expect(caseStudyPageSchema.safeParse(data).error?.issues ?? []).toEqual([]);
    expect(data.phases).toEqual(
      ROADMAP.phases.map((p) => ({
        title: p.title,
        summary: p.summary,
        image: p.imageUrl ? { src: p.imageUrl, alt: p.imageAlt ?? p.title } : null,
        sections: p.sections.map(({ anchor, ...s }) => ({ id: anchor, ...s })),
      })),
    );
    expect(
      data.phases
        .flatMap((p: { sections: { blocks: { type: string }[] }[] }) => p.sections)
        .flatMap((s: { blocks: { type: string }[] }) => s.blocks)
        .map((b: { type: string }) => b.type),
    ).toEqual(ALL_BLOCKS.map((b) => b.type));
    expect(data.hero).toEqual({
      eyebrow: null,
      headline: `H1 all-blocks`,
      coverCaption: null,
      facts: [],
    });
    expect(data.showcase).toBeNull();
  });

  it('the editor reads the same roadmap back', async () => {
    const { data } = await json(adminReq(writer, 'GET', `/case-studies/${id}`));
    expect(data.phases).toEqual(ROADMAP.phases);
  });

  it('the hero facts, metrics and showcase lists', async () => {
    await expectOk(
      adminReq(writer, 'PUT', `/case-studies/${id}/metrics`, {
        items: [{ value: '30%', label: 'Fewer tickets', detail: '' }],
      }),
    );
    await expectOk(
      adminReq(writer, 'PUT', `/case-studies/${id}/hero-facts`, {
        items: [{ label: 'Industry', value: 'Retail' }],
      }),
    );
    await expectOk(
      adminReq(writer, 'PUT', `/case-studies/${id}/slides`, {
        items: [{ src: COVER, alt: 'Screen', title: 'Inbox', caption: null }],
      }),
    );
    await expectOk(adminReq(writer, 'PATCH', `/case-studies/${id}`, { showcaseTitle: 'Screens' }));
    const { data } = await json(publicGet(`/case-studies/${PREFIX}all-blocks`, KEY_MAIN));
    expect(data.metrics).toEqual([{ value: '30%', label: 'Fewer tickets', detail: null }]);
    expect(data.hero.facts).toEqual([{ label: 'Industry', value: 'Retail' }]);
    expect(data.showcase).toEqual({
      eyebrow: null,
      title: 'Screens',
      intro: null,
      slides: [{ src: COVER, alt: 'Screen', title: 'Inbox', caption: null }],
    });
    expect(caseStudyPageSchema.safeParse(data).error?.issues ?? []).toEqual([]);
  });

  it('is 404 for a draft, another site and a missing slug', async () => {
    await makeCaseStudy('draft-one', { draft: true });
    expect((await publicGet(`/case-studies/${PREFIX}draft-one`, KEY_MAIN)).status).toBe(404);
    expect((await publicGet(`/case-studies/${PREFIX}all-blocks`, KEY_P1)).status).toBe(404);
    expect((await publicGet('/case-studies/no-such-case', KEY_MAIN)).status).toBe(404);
  });

  it('the list follows each site’s own order and featured', async () => {
    const p1Only = await makeCaseStudy('p1-only', { siteIds: [p1Id] });
    await db
      .update(m)
      .set({ displayOrder: 0, isFeatured: true })
      .where(and(eq(m.entityType, 'CASE_STUDY'), eq(m.entityId, p1Only), eq(m.siteId, p1Id)));
    await cache.delByPrefix('site:');
    const p1 = (await json(publicGet('/case-studies', KEY_P1))).data;
    expect(p1[0]).toMatchObject({ slug: `${PREFIX}p1-only`, featured: true });
    expect(p1.filter((x: { featured: boolean }) => x.featured)).toHaveLength(2); // and Velora
    const main = (await json(publicGet('/case-studies', KEY_MAIN))).data;
    expect(main.map((x: { slug: string }) => x.slug)).not.toContain(`${PREFIX}p1-only`);
    expect(main[0].slug).toBe('velora');
  });
});

describe('PUT /roadmap refuses a bad tree and changes nothing', () => {
  let id = '';
  beforeAll(async () => {
    id = await makeCaseStudy('bad-roadmap', { draft: true });
  });

  /** The roadmap with one block or section swapped */
  const withBlock = (block: unknown) => ({
    phases: [{ title: 'P', summary: null, sections: [section('only', [block])] }],
  });
  const cases: [string, unknown][] = [
    [
      'a phase picture that is not a site path or https link',
      { phases: [{ title: 'P', imageUrl: 'javascript:alert(1)', sections: [section('a', [])] }] },
    ],
    [
      'alt text for a phase without a picture',
      { phases: [{ title: 'P', imageAlt: 'A picture', sections: [section('a', [])] }] },
    ],
    [
      'the same anchor twice',
      { phases: [{ title: 'P', sections: [section('same', []), section('same', [])] }] },
    ],
    [
      'an alias that is another section’s anchor',
      { phases: [{ title: 'P', sections: [section('a', []), section('b', [], { aliases: ['a'] })] }] },
    ],
    [
      'a table row with too few cells',
      withBlock({
        type: 'table',
        caption: 'T',
        columns: ['A', 'B', 'C'],
        rows: [['1', '2']],
        badgeColumns: [],
      }),
    ],
    [
      'an unknown badge column',
      withBlock({
        type: 'table',
        caption: 'T',
        columns: ['A', 'B'],
        rows: [['1', '2']],
        badgeColumns: ['Z'],
      }),
    ],
    [
      'five parallel paths',
      withBlock({
        type: 'architecture',
        flow: [{ kind: 'branches', items: [1, 2, 3, 4, 5].map((n) => ({ title: `B${n}` })) }],
      }),
    ],
    [
      'five segments',
      withBlock({
        type: 'distribution',
        caption: 'D',
        segments: [1, 2, 3, 4, 5].map((n) => ({ value: n, label: `S${n}` })),
      }),
    ],
    [
      'a Critical likelihood',
      withBlock({
        type: 'riskMatrix',
        risks: [
          {
            name: 'R',
            likelihood: 'Critical',
            impact: 'High',
            severity: 'High',
            mitigation: 'M',
            recovery: 'R',
          },
        ],
      }),
    ],
    [
      'the contact block in a middle section',
      { phases: [{ title: 'P', sections: [section('a', [{ type: 'cta' }]), section('b', [])] }] },
    ],
    [
      'a javascript: link',
      withBlock({ type: 'video', src: 'javascript:alert(1)', poster: '/p.webp', label: 'V' }),
    ],
    [
      'a data: link',
      withBlock({ type: 'video', src: 'data:video/mp4;base64,AAA', poster: '/p.webp', label: 'V' }),
    ],
    [
      'a //host link',
      withBlock({ type: 'video', src: '//evil.example/v.mp4', poster: '/p.webp', label: 'V' }),
    ],
  ];

  it.each(cases)('%s → 400', async (_name, body) => {
    const before = (await json(adminReq(writer, 'GET', `/case-studies/${id}`))).data.phases;
    const res = await adminReq(writer, 'PUT', `/case-studies/${id}/roadmap`, body);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('VALIDATION_ERROR');
    expect((await json(adminReq(writer, 'GET', `/case-studies/${id}`))).data.phases).toEqual(before);
  });

  it('a wrong field is named by its place in the tree', async () => {
    const res = await adminReq(
      writer,
      'PUT',
      `/case-studies/${id}/roadmap`,
      withBlock({
        type: 'table',
        caption: 'T',
        columns: ['A', 'B', 'C'],
        rows: [['1', '2']],
        badgeColumns: [],
      }),
    );
    expect((await res.json()).error.details).toEqual([
      { path: 'phases.0.sections.0.blocks.0.rows.0', message: 'Every row needs 3 cells, one per column' },
    ]);
  });

  it('blank optional text becomes null', async () => {
    await expectOk(
      adminReq(writer, 'PUT', `/case-studies/${id}/roadmap`, {
        phases: [
          {
            title: 'P',
            summary: '  ',
            sections: [
              section('only', [{ type: 'video', src: '/v.mp4', poster: '/p.webp', label: 'V', caption: '' }]),
            ],
          },
        ],
      }),
    );
    const { data } = await json(adminReq(writer, 'GET', `/case-studies/${id}`));
    expect(data.phases[0].summary).toBeNull();
    expect(data.phases[0].sections[0].blocks[0].caption).toBeNull();
  });
});

describe('publish, slug and revalidation', () => {
  it('publish needs a cover, its alt text, the page headline and a section', async () => {
    const res = await adminReq(writer, 'POST', '/case-studies', {
      slug: `${PREFIX}empty`,
      client: 'C',
      headline: 'H',
      summary: 'S',
    });
    const { data } = await res.json();
    const pub = await adminReq(writer, 'POST', `/case-studies/${data.id}/publish`);
    expect(pub.status).toBe(400);
    const body = await pub.json();
    expect(body.error.code).toBe('PUBLISH_INCOMPLETE');
    expect(body.error.details.missing).toEqual([
      'Cover picture',
      'Cover alt text',
      'Page headline (H1)',
      'At least one phase with a section',
    ]);
  });

  it('a taken slug is a 409', async () => {
    const res = await adminReq(writer, 'POST', '/case-studies', {
      slug: 'velora',
      client: 'C',
      headline: 'H',
      summary: 'S',
    });
    expect(res.status).toBe(409);
  });

  it('a save refreshes the sites that show it; a new slug refreshes the old and the new page', async () => {
    const id = await makeCaseStudy('slug-old');
    const spy = vi.spyOn(Revalidation, 'dispatch');
    await expectOk(adminReq(writer, 'PATCH', `/case-studies/${id}`, { slug: `${PREFIX}slug-new` }));
    const [target] = spy.mock.calls.at(-1)!;
    expect(target.tags).toEqual(
      expect.arrayContaining([
        'case-studies',
        `case-study:${PREFIX}slug-old`,
        `case-study:${PREFIX}slug-new`,
      ]),
    );
    expect(target.siteIds).toEqual([mainId]);
    await expectOk(adminReq(writer, 'PUT', `/case-studies/${id}/roadmap`, ROADMAP));
    expect(spy.mock.calls.at(-1)![0].tags).toContain(`case-study:${PREFIX}slug-new`);
    spy.mockRestore();
  });

  it('moving it to other sites refreshes the old and the new ones', async () => {
    const id = await makeCaseStudy('move-sites');
    const spy = vi.spyOn(Revalidation, 'dispatch');
    await expectOk(adminReq(writer, 'PUT', `/case-studies/${id}/sites`, { siteIds: [p1Id] }));
    expect(spy.mock.calls.at(-1)![0].siteIds.sort()).toEqual([mainId, p1Id].sort());
    spy.mockRestore();
  });

  it('delete removes its rows and its website rows', async () => {
    const id = await makeCaseStudy('to-delete');
    await expectOk(adminReq(writer, 'DELETE', `/case-studies/${id}`));
    expect((await adminReq(writer, 'GET', `/case-studies/${id}`)).status).toBe(404);
    const left = await db
      .select()
      .from(m)
      .where(and(eq(m.entityType, 'CASE_STUDY'), eq(m.entityId, id)));
    expect(left).toEqual([]);
  });
});
