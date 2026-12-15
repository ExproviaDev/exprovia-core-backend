import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, eq, inArray, like } from 'drizzle-orm';
import { db } from '../src/config/db';
import { contentSiteMappings as m, insightCategories, insights, sites } from '../src/db/schema';
import { cache } from '../src/services/cache.service';
import { Revalidation } from '../src/services/revalidation.service';
import { headingId, plainText, readMinutes, SITE_AUTHOR_ROLE } from '../src/services/insightPage.service';
import { inlineIssue, publicInsightsQuery } from '../src/validators/insight.validator';
import { KEY_MAIN, KEY_P1, adminReq, loginAs, publicGet } from './helpers';

/** Every test article's slug starts with this, so afterAll can remove them all */
const PREFIX = 'zz-test-';
const COVER = 'https://res.cloudinary.com/demo/image/upload/insight-cover.webp';
const PIC = 'https://res.cloudinary.com/demo/image/upload/insight-body.webp';

let writer = '';
let mainId = '';
let p1Id = '';
let mainName = '';
let categoryId = '';

const json = async (res: Response | Promise<Response>) => (await res).json();

/** Every block type once, with two headings that would get the same id */
const ALL_BLOCKS = [
  { type: 'heading', level: 2, anchor: null, text: 'Overview' },
  { type: 'paragraph', text: 'Read **this** [guide](/insights) first.' },
  { type: 'heading', level: 3, text: 'Overview' },
  { type: 'heading', level: 2, anchor: 'overview-2', text: 'Again' },
  { type: 'list', ordered: true, items: ['**Goal** first', 'Then tools'] },
  { type: 'callout', title: 'Note', text: 'Keep it small.' },
  { type: 'quote', text: 'Small is reliable.', cite: 'Team' },
  { type: 'image', imageUrl: PIC, imageAlt: 'A diagram', caption: 'The loop' },
  {
    type: 'table',
    rows: [
      { isHeader: true, cells: ['Part', 'Job'] },
      { isHeader: false, cells: ['Model', 'Reads'] },
      { isHeader: false, cells: ['Tools', 'Act'] },
    ],
  },
  { type: 'code', language: 'javascript', code: 'run();' },
];

/** A new article through the admin API; published on the given sites unless draft */
async function makeArticle(
  name: string,
  opts: { siteIds?: string[]; publishedAt?: string; draft?: boolean; blocks?: unknown[] } = {},
) {
  const res = await adminReq(writer, 'POST', '/insights', {
    title: `Test ${name}`,
    slug: `${PREFIX}${name}`,
    excerpt: `About ${name}`,
    categoryId,
  });
  expect(res.status).toBe(201);
  const { data } = await res.json();
  const id: string = data.id;
  await expectOk(
    adminReq(writer, 'PATCH', `/insights/${id}`, {
      coverUrl: COVER,
      coverAlt: 'Cover',
      publishedAt: opts.publishedAt ?? '2026-01-01',
    }),
  );
  await expectOk(adminReq(writer, 'PUT', `/insights/${id}/blocks`, { blocks: opts.blocks ?? ALL_BLOCKS }));
  await expectOk(adminReq(writer, 'PUT', `/insights/${id}/sites`, { siteIds: opts.siteIds ?? [mainId] }));
  if (!opts.draft) await expectOk(adminReq(writer, 'POST', `/insights/${id}/publish`));
  return id;
}

async function expectOk(res: Response | Promise<Response>) {
  const r = await res;
  if (r.status >= 300) throw new Error(`${r.status} ${await r.text()}`);
  return r.json();
}

beforeAll(async () => {
  writer = await loginAs('writer@exprovia.test');
  const all = await db.select().from(sites);
  const main = all.find((s) => s.slug === 'exprovia-main')!;
  mainId = main.id;
  mainName = main.name;
  p1Id = all.find((s) => s.slug === 'portfolio-1')!.id;
  const [c] = await db.select().from(insightCategories).where(eq(insightCategories.slug, 'ai-agents'));
  categoryId = c!.id;
});

afterAll(async () => {
  const rows = await db
    .select({ id: insights.id })
    .from(insights)
    .where(like(insights.slug, `${PREFIX}%`));
  const ids = rows.map((r) => r.id);
  if (ids.length) {
    await db.delete(m).where(and(eq(m.entityType, 'INSIGHT'), inArray(m.entityId, ids)));
    await db.delete(insights).where(inArray(insights.id, ids));
  }
  await db.delete(insightCategories).where(like(insightCategories.slug, `${PREFIX}%`));
  await cache.delByPrefix('site:');
});

describe('seed', () => {
  it('has 6 coloured categories and 2 draft samples, both in AI & Agents', async () => {
    const cats = await db.select().from(insightCategories);
    expect(cats.map((c) => c.slug)).toEqual(
      expect.arrayContaining(['ai-agents', 'automation-integrations', 'web-development']),
    );
    expect(cats.every((c) => /^#[0-9A-F]{6}$/.test(c.color ?? ''))).toBe(true);
    const samples = await db
      .select({ status: insights.status, categoryId: insights.categoryId })
      .from(insights)
      .where(inArray(insights.slug, ['ai-agent-development-process', 'openai-api-tutorial']));
    expect(samples).toHaveLength(2);
    expect(samples.every((s) => s.status === 'draft' && s.categoryId === categoryId)).toBe(true);
  });
});

describe('public article page', () => {
  it('sends every block type, FAQ, and the website as the author', async () => {
    const id = await makeArticle('shape');
    await expectOk(
      adminReq(writer, 'PUT', `/insights/${id}/faqs`, {
        items: [{ question: 'Why?', answer: 'See [this](#overview).' }],
      }),
    );
    const { data } = await json(publicGet(`/insights/${PREFIX}shape`, KEY_MAIN));
    expect(data.author).toEqual({ name: mainName, role: SITE_AUTHOR_ROLE, avatarUrl: null });
    expect(data.published).toBe(true);
    expect(data.publishedAt).toBe('2026-01-01');
    expect(data.tone).toMatch(/^[pst]$/);
    expect(data.color).toMatch(/^#[0-9A-F]{6}$/);
    expect(data.cover).toEqual({ src: COVER, alt: 'Cover' });
    expect(data.body.map((b: { type: string }) => b.type)).toEqual(ALL_BLOCKS.map((b) => b.type));
    // a paragraph has no cite (it is a quote's field)
    expect(data.body[1]).toEqual({ type: 'paragraph', text: 'Read **this** [guide](/insights) first.' });
    expect(data.body[6]).toEqual({ type: 'quote', text: 'Small is reliable.', cite: 'Team' });
    expect(data.body[7]).toEqual({ type: 'image', src: PIC, alt: 'A diagram', caption: 'The loop' });
    expect(data.body[8]).toEqual({
      type: 'table',
      header: ['Part', 'Job'],
      rows: [
        ['Model', 'Reads'],
        ['Tools', 'Act'],
      ],
    });
    expect(data.body[9]).toEqual({ type: 'code', language: 'javascript', code: 'run();' });
    expect(data.faqs).toEqual([{ question: 'Why?', answer: 'See [this](#overview).' }]);
  });

  it('gives every heading its own id, even when an anchor repeats a made-up one', async () => {
    const { data } = await json(publicGet(`/insights/${PREFIX}shape`, KEY_MAIN));
    const ids = data.body
      .filter((b: { type: string }) => b.type === 'heading')
      .map((b: { id: string }) => b.id);
    expect(ids).toEqual(['overview', 'overview-2', 'overview-2-2']);
  });

  it('has no CTA: the page sends none and the admin cannot save one', async () => {
    const id = await makeArticle('no-cta');
    const { data } = await json(publicGet(`/insights/${PREFIX}no-cta`, KEY_MAIN));
    expect(data).not.toHaveProperty('cta');
    // CTA fields are not part of the article any more: a PATCH with only them changes nothing
    const res = await adminReq(writer, 'PATCH', `/insights/${id}`, { ctaLabel: 'Go', ctaHref: '/go' });
    expect(res.status).toBe(400);
    const { data: admin } = await json(adminReq(writer, 'GET', `/insights/${id}`));
    expect(admin).not.toHaveProperty('ctaLabel');
  });

  it('is 404 for a draft, another site and a missing slug', async () => {
    await makeArticle('draft-one', { draft: true });
    expect((await publicGet(`/insights/${PREFIX}draft-one`, KEY_MAIN)).status).toBe(404);
    expect((await publicGet(`/insights/${PREFIX}shape`, KEY_P1)).status).toBe(404);
    expect((await publicGet(`/insights/${PREFIX}nothing-here`, KEY_MAIN)).status).toBe(404);
    expect((await publicGet('/insights/Bad_Slug', KEY_MAIN)).status).toBe(400);
  });

  it('lists related articles only when published and on this site', async () => {
    const a = await makeArticle('rel-a');
    const b = await makeArticle('rel-b');
    const draft = await makeArticle('rel-draft', { draft: true });
    const other = await makeArticle('rel-other', { siteIds: [p1Id] });
    await expectOk(adminReq(writer, 'PUT', `/insights/${a}/related`, { insightIds: [draft, other, b] }));
    const { data } = await json(publicGet(`/insights/${PREFIX}rel-a`, KEY_MAIN));
    expect(data.related).toEqual([`${PREFIX}rel-b`]);
    // the editor gets all three, in order, with their titles
    const editor = await json(adminReq(writer, 'GET', `/insights/${a}`));
    expect(editor.data.related.map((r: { id: string }) => r.id)).toEqual([draft, other, b]);
    expect(editor.data.related[0]).toMatchObject({ title: 'Test rel-draft', status: 'draft' });
  });
});

describe('public list', () => {
  it('is newest first, takes ?limit, and featured is per site', async () => {
    const older = await makeArticle('old', { publishedAt: '2030-01-01', siteIds: [mainId, p1Id] });
    await makeArticle('new', { publishedAt: '2030-02-01', siteIds: [mainId, p1Id] });
    await db
      .update(m)
      .set({ isFeatured: true })
      .where(and(eq(m.entityType, 'INSIGHT'), eq(m.entityId, older), eq(m.siteId, p1Id)));
    await cache.delByPrefix('site:');

    const { data } = await json(publicGet('/insights?limit=2', KEY_MAIN));
    expect(data.map((x: { slug: string }) => x.slug)).toEqual([`${PREFIX}new`, `${PREFIX}old`]);
    expect(data[1].featured).toBe(false);
    const p1 = await json(publicGet('/insights', KEY_P1));
    expect(p1.data.find((x: { slug: string }) => x.slug === `${PREFIX}old`).featured).toBe(true);
    expect((await publicGet('/insights?limit=0', KEY_MAIN)).status).toBe(400);
  });

  it('works out read time from every word (table cells and captions too)', async () => {
    const words = (n: number) => Array.from({ length: n }, () => 'word').join(' ');
    await makeArticle('long', {
      publishedAt: '2020-01-01',
      blocks: [
        { type: 'paragraph', text: words(150) },
        { type: 'table', rows: [{ isHeader: false, cells: [words(100), words(100)] }] },
        { type: 'image', imageUrl: PIC, imageAlt: 'x', caption: words(60) },
      ],
    });
    const { data } = await json(publicGet('/insights', KEY_MAIN));
    // 150 + 200 + 60 + 1 (alt is not read) = 410 words → 3 minutes
    expect(data.find((x: { slug: string }) => x.slug === `${PREFIX}long`).readMinutes).toBe(3);
  });

  it('pages with a cursor: every article once, in order, even when a new one comes in between', async () => {
    const { data: cat } = await expectOk(
      adminReq(writer, 'POST', '/insight-categories', { slug: `${PREFIX}cat-pages`, label: 'P', tag: 'P' }),
    );
    const inCat = async (name: string, publishedAt: string) => {
      const id = await makeArticle(name, { publishedAt });
      await expectOk(adminReq(writer, 'PATCH', `/insights/${id}`, { categoryId: cat.id }));
      return id;
    };
    // pg-b and pg-c share a date: the title breaks the tie
    await inCat('pg-a', '2031-05-01');
    await inCat('pg-c', '2031-04-01');
    await inCat('pg-b', '2031-04-01');
    await inCat('pg-d', '2031-03-01');
    const pick = await inCat('pg-e', '2031-02-01');
    await db
      .update(m)
      .set({ isFeatured: true })
      .where(and(eq(m.entityType, 'INSIGHT'), eq(m.entityId, pick), eq(m.siteId, mainId)));
    await cache.delByPrefix('site:');

    const base = `/insights?category=${PREFIX}cat-pages&limit=2`;
    const slugs = (r: { data: { slug: string }[] }) => r.data.map((x) => x.slug.replace(PREFIX, ''));
    const one = await json(publicGet(base, KEY_MAIN));
    expect(slugs(one)).toEqual(['pg-a', 'pg-b']);
    expect(one.meta).toEqual({ nextCursor: expect.any(String), hasMore: true });

    // a newer article after page 1 does not shift page 2
    await inCat('pg-new', '2031-06-01');
    const two = await json(publicGet(`${base}&cursor=${one.meta.nextCursor}`, KEY_MAIN));
    expect(slugs(two)).toEqual(['pg-c', 'pg-d']);
    const three = await json(publicGet(`${base}&cursor=${two.meta.nextCursor}`, KEY_MAIN));
    expect(slugs(three)).toEqual(['pg-e']);
    expect(three.meta).toEqual({ nextCursor: null, hasMore: false });

    // no limit: a page of 12 (here all 6), the same shape
    const all = await json(publicGet(`/insights?category=${PREFIX}cat-pages`, KEY_MAIN));
    expect(slugs(all)).toEqual(['pg-new', 'pg-a', 'pg-b', 'pg-c', 'pg-d', 'pg-e']);
    expect(all.meta).toEqual({ nextCursor: null, hasMore: false });
    expect(all).toEqual(await json(publicGet(`/insights?category=${PREFIX}cat-pages&limit=12`, KEY_MAIN)));
    expect(publicInsightsQuery.parse({}).limit).toBe(12);

    // featured: only this site's Editor's pick; another site has none in it
    const featured = await json(publicGet(`${base}&featured=true`, KEY_MAIN));
    expect(slugs(featured)).toEqual(['pg-e']);
    expect((await json(publicGet(`/insights?category=${PREFIX}cat-pages`, KEY_P1))).data).toEqual([]);
    expect((await json(publicGet('/insights?category=no-such-category', KEY_MAIN))).data).toEqual([]);
  });

  it('a bad cursor, category or featured is 400 on that field', async () => {
    for (const [query, path] of [
      ['cursor=not-a-cursor', 'cursor'],
      [`cursor=${Buffer.from('["2031-01-01","x","nope"]').toString('base64url')}`, 'cursor'],
      // the right shape, but no such day: 400, never a database error (500)
      ...['2031-13-45', '2031-02-30', '2031-00-10'].map((day) => [
        `cursor=${Buffer.from(JSON.stringify([day, 'x', '00000000-0000-4000-8000-000000000000'])).toString('base64url')}`,
        'cursor',
      ]),
      ['category=Bad_Slug', 'category'],
      ['featured=yes', 'featured'],
    ]) {
      const res = await publicGet(`/insights?${query}`, KEY_MAIN);
      expect(res.status, query).toBe(400);
      const body = await res.json();
      expect(body.error.details[0].path, query).toBe(path);
    }
  });

  it('categories: in order, with tone and colour', async () => {
    const { data } = await json(publicGet('/insight-categories', KEY_MAIN));
    expect(data[0]).toMatchObject({ id: 'ai-agents', label: 'AI & Agents', tone: 'p', order: 0 });
    expect(data[0].color).toMatch(/^#[0-9A-F]{6}$/);
  });

  it('categories: only the ones with a published article on this site', async () => {
    const cat = async (slug: string) =>
      (
        await expectOk(
          adminReq(writer, 'POST', '/insight-categories', {
            slug: `${PREFIX}${slug}`,
            label: slug,
            tag: slug,
          }),
        )
      ).data.id as string;
    await cat('cat-empty');
    const drafts = await cat('cat-drafts');
    const p1Only = await cat('cat-p1');
    const draft = await makeArticle('cat-draft', { draft: true });
    const onP1 = await makeArticle('cat-on-p1', { siteIds: [p1Id] });
    await expectOk(adminReq(writer, 'PATCH', `/insights/${draft}`, { categoryId: drafts }));
    await expectOk(adminReq(writer, 'PATCH', `/insights/${onP1}`, { categoryId: p1Only }));
    await cache.delByPrefix('site:');

    const ids = async (key: string) =>
      (await json(publicGet('/insight-categories', key))).data.map((c: { id: string }) => c.id);
    const main = await ids(KEY_MAIN);
    const p1 = await ids(KEY_P1);
    expect(main).toContain('ai-agents');
    expect(main).not.toContain(`${PREFIX}cat-empty`);
    expect(main).not.toContain(`${PREFIX}cat-drafts`);
    expect(main).not.toContain(`${PREFIX}cat-p1`);
    expect(p1).toContain(`${PREFIX}cat-p1`);

    // unpublishing its only article takes the category off the filter, and refreshes it
    const spy = vi.spyOn(Revalidation, 'dispatch');
    await expectOk(adminReq(writer, 'POST', `/insights/${onP1}/unpublish`));
    expect(spy.mock.calls.at(-1)![0].tags).toContain('insight-categories');
    spy.mockRestore();
    await cache.delByPrefix('site:');
    expect(await ids(KEY_P1)).not.toContain(`${PREFIX}cat-p1`);
  });
});

describe('admin: body, publish, related', () => {
  const bad: [string, unknown][] = [
    ['a heading without text', { type: 'heading', level: 2, text: '' }],
    ['a blank paragraph', { type: 'paragraph', text: '   ' }],
    ['an image without alt', { type: 'image', imageUrl: PIC, imageAlt: '' }],
    ['a non-Cloudinary picture', { type: 'image', imageUrl: 'https://evil.example/x.webp', imageAlt: 'x' }],
    [
      'table rows of different sizes',
      {
        type: 'table',
        rows: [
          { isHeader: true, cells: ['a', 'b'] },
          { isHeader: false, cells: ['1', '2', '3'] },
        ],
      },
    ],
    [
      'a header on the second row',
      {
        type: 'table',
        rows: [
          { isHeader: false, cells: ['a', 'b'] },
          { isHeader: true, cells: ['1', '2'] },
        ],
      },
    ],
    ['a <script> tag', { type: 'paragraph', text: 'Hi <script>alert(1)</script>' }],
    ['a javascript: link', { type: 'paragraph', text: '[x](javascript:alert(1))' }],
    ['a //host link', { type: 'callout', text: '[x](//evil.example)' }],
    ['a link without text', { type: 'list', ordered: false, items: ['[](/x)'] }],
    ['a blank code block', { type: 'code', code: '  \n ' }],
  ];
  it.each(bad)('rejects %s with 400 and keeps the old body', async (_name, block) => {
    const id = (
      await db
        .select({ id: insights.id })
        .from(insights)
        .where(eq(insights.slug, `${PREFIX}shape`))
    )[0]!.id;
    const res = await adminReq(writer, 'PUT', `/insights/${id}/blocks`, { blocks: [ALL_BLOCKS[1], block] });
    expect(res.status).toBe(400);
    const { data } = await json(adminReq(writer, 'GET', `/insights/${id}`));
    expect(data.blocks).toHaveLength(ALL_BLOCKS.length);
  });

  it('will not publish without a cover, and says what is missing', async () => {
    const res = await adminReq(writer, 'POST', '/insights', {
      title: 'Bare',
      slug: `${PREFIX}bare`,
      excerpt: 'x',
      categoryId,
    });
    const { data } = await res.json();
    const pub = await adminReq(writer, 'POST', `/insights/${data.id}/publish`);
    expect(pub.status).toBe(400);
    const body = await pub.json();
    expect(body.error.details.missing).toEqual([
      'Cover picture',
      'Cover alt text',
      'At least one body block',
    ]);
  });

  it('related: not itself, at most 3', async () => {
    const id = await makeArticle('rel-self', { draft: true });
    expect((await adminReq(writer, 'PUT', `/insights/${id}/related`, { insightIds: [id] })).status).toBe(400);
    const four = Array.from({ length: 4 }, (_, i) => `00000000-0000-4000-8000-00000000000${i}`);
    expect((await adminReq(writer, 'PUT', `/insights/${id}/related`, { insightIds: four })).status).toBe(400);
  });

  it('a missing article is 404 on every tab, not 500', async () => {
    const missing = '00000000-0000-4000-8000-000000000099';
    expect((await adminReq(writer, 'PUT', `/insights/${missing}/faqs`, { items: [] })).status).toBe(404);
    expect((await adminReq(writer, 'PUT', `/insights/${missing}/related`, { insightIds: [] })).status).toBe(
      404,
    );
    expect((await adminReq(writer, 'PUT', `/insights/${missing}/blocks`, { blocks: [] })).status).toBe(404);
    expect((await adminReq(writer, 'PATCH', `/insights/${missing}`, { title: 'x' })).status).toBe(404);
    expect((await adminReq(writer, 'DELETE', `/insights/${missing}`)).status).toBe(404);
  });

  it('a slug in use is 409, on create and on rename', async () => {
    const dup = { title: 'Dup', slug: `${PREFIX}shape`, excerpt: 'x', categoryId };
    expect((await adminReq(writer, 'POST', '/insights', dup)).status).toBe(409);
    const id = await makeArticle('rename', { draft: true });
    expect((await adminReq(writer, 'PATCH', `/insights/${id}`, { slug: `${PREFIX}shape` })).status).toBe(409);
  });

  it('websites: GET and PUT answer { siteIds }', async () => {
    const id = await makeArticle('sites', { draft: true });
    expect((await json(adminReq(writer, 'GET', `/insights/${id}/sites`))).data).toEqual({
      siteIds: [mainId],
    });
    const put = await json(adminReq(writer, 'PUT', `/insights/${id}/sites`, { siteIds: [p1Id] }));
    expect(put.data).toEqual({ siteIds: [p1Id] });
  });

  it('delete removes its website rows too', async () => {
    const id = await makeArticle('gone');
    await expectOk(adminReq(writer, 'DELETE', `/insights/${id}`));
    const left = await db
      .select()
      .from(m)
      .where(and(eq(m.entityType, 'INSIGHT'), eq(m.entityId, id)));
    expect(left).toHaveLength(0);
    expect((await publicGet(`/insights/${PREFIX}gone`, KEY_MAIN)).status).toBe(404);
  });
});

describe('admin: categories', () => {
  it('409 when articles use it, 404 when missing, 409 on a used slug', async () => {
    const res = await adminReq(writer, 'DELETE', `/insight-categories/${categoryId}`);
    expect(res.status).toBe(409);
    expect(
      (await adminReq(writer, 'DELETE', '/insight-categories/00000000-0000-4000-8000-000000000098')).status,
    ).toBe(404);
    const dup = { slug: 'ai-agents', label: 'Dup', tag: 'Dup' };
    expect((await adminReq(writer, 'POST', '/insight-categories', dup)).status).toBe(409);
  });

  it('an empty one can be deleted; a colour is saved in capitals', async () => {
    const { data } = await expectOk(
      adminReq(writer, 'POST', '/insight-categories', {
        slug: `${PREFIX}cat`,
        label: 'T',
        tag: 'T',
        color: '#0b8f6e',
      }),
    );
    expect(data.color).toBe('#0B8F6E');
    await expectOk(adminReq(writer, 'DELETE', `/insight-categories/${data.id}`));
  });

  it('creating a category refreshes category lists even before it has articles', async () => {
    const spy = vi.spyOn(Revalidation, 'dispatch');
    try {
      await expectOk(
        adminReq(writer, 'POST', '/insight-categories', {
          slug: `${PREFIX}new-cat`,
          label: 'New',
          tag: 'New',
        }),
      );
      const [target] = spy.mock.calls.at(-1)!;
      expect(target.tags).toEqual(['insight-categories']);
      const activeSites = await db.select({ id: sites.id }).from(sites).where(eq(sites.isActive, true));
      expect(target.siteIds).toContain(mainId);
      expect(target.siteIds).toEqual(expect.arrayContaining(activeSites.map((site) => site.id)));
    } finally {
      spy.mockRestore();
      await db.delete(insightCategories).where(eq(insightCategories.slug, `${PREFIX}new-cat`));
    }
  });

  it('reorder refreshes the category list on the sites', async () => {
    const spy = vi.spyOn(Revalidation, 'dispatch');
    const { data } = await json(adminReq(writer, 'GET', '/insight-categories'));
    const ids = data.map((c: { id: string }) => c.id);
    await expectOk(adminReq(writer, 'PUT', '/insight-categories/reorder', { ids: [...ids].reverse() }));
    await expectOk(adminReq(writer, 'PUT', '/insight-categories/reorder', { ids }));
    const [target] = spy.mock.calls.at(-1)!;
    expect(target.tags).toEqual(['insight-categories']);
    expect(target.siteIds).toContain(mainId);
    spy.mockRestore();
  });
});

describe('revalidation', () => {
  it('an article: its page, the list, and pages that list it as related', async () => {
    const [b] = await db
      .select({ id: insights.id })
      .from(insights)
      .where(eq(insights.slug, `${PREFIX}rel-b`));
    const t = await Revalidation.collectInsight(b!.id);
    expect(t.tags).toEqual(
      expect.arrayContaining(['insights', `insight:${PREFIX}rel-b`, `insight:${PREFIX}rel-a`]),
    );
    expect(t.siteIds).toEqual([mainId]);
  });

  it('a renamed slug refreshes the old and the new page', async () => {
    const id = await makeArticle('slug-old');
    const spy = vi.spyOn(Revalidation, 'dispatch');
    await expectOk(adminReq(writer, 'PATCH', `/insights/${id}`, { slug: `${PREFIX}slug-new` }));
    const [target] = spy.mock.calls.at(-1)!;
    expect(target.tags).toEqual(
      expect.arrayContaining([`insight:${PREFIX}slug-old`, `insight:${PREFIX}slug-new`]),
    );
    spy.mockRestore();
  });

  it('a category: only the sites that show its articles', async () => {
    const { data } = await expectOk(
      adminReq(writer, 'POST', '/insight-categories', { slug: `${PREFIX}cat-sites`, label: 'S', tag: 'S' }),
    );
    const id = await makeArticle('in-cat', { siteIds: [p1Id] });
    await expectOk(adminReq(writer, 'PATCH', `/insights/${id}`, { categoryId: data.id }));
    const t = await Revalidation.collectInsightCategory(data.id);
    expect(t.siteIds).toEqual([p1Id]);
    expect(t.tags).toEqual(['insight-categories', 'insights', 'home-insights', `insight:${PREFIX}in-cat`]);
  });
});

describe('helpers', () => {
  it('plainText and headingId drop every mark (bold, italic, struck, code, links)', () => {
    expect(plainText('Read **this** [guide](/x)')).toBe('Read this guide');
    expect(plainText('***A*** **b** *c* ~~d~~ `e` [f](/g)')).toBe('A b c d e f');
    expect(plainText('2 * 3 * 4 and * not *')).toBe('2 * 3 * 4 and * not *');
    expect(headingId('What Is an AI Agent, **Really**?')).toBe('what-is-an-ai-agent-really');
    expect(headingId('2026 plan')).toBe('section-2026-plan');
  });

  it('readMinutes is at least 1', () => {
    expect(readMinutes([])).toBe(1);
  });

  it('inlineIssue allows only safe links', () => {
    expect(inlineIssue('[a](/x) [b](#y) [c](https://z.example)')).toBeNull();
    expect(inlineIssue('***a*** **b** *c* ~~d~~ `e` [f](/g)')).toBeNull(); // every mark is allowed
    expect(inlineIssue('[a](//evil.example)')).toMatch(/not a safe link/);
    expect(inlineIssue('[a](data:text/html,x)')).toMatch(/not a safe link/);
    expect(inlineIssue('[a](/x (y))')).not.toBeNull();
    expect(inlineIssue('<b>x</b>')).toMatch(/HTML/);
  });
});
