import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { adminReq, loginAs } from './helpers';

// The Work editor saves one tab at a time, so PATCH must only touch the keys it was sent.
describe('admin work: partial updates', () => {
  let writer: string;
  let categoryId: string;
  let workId: string;

  const getWork = async () => (await (await adminReq(writer, 'GET', `/work/${workId}`)).json()).data;

  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
    const cat = await adminReq(writer, 'POST', '/work-categories', {
      slug: 'qa-work-cat',
      name: 'QA Work category',
      position: 3,
      status: 'published',
    });
    expect(cat.status).toBe(201);
    categoryId = (await cat.json()).data.id;

    const work = await adminReq(writer, 'POST', '/work', {
      name: 'QA Work item',
      slug: 'qa-work-item',
      categoryId,
      summary: 'A Work item for tests.',
    });
    expect(work.status).toBe(201);
    workId = (await work.json()).data.id;

    const full = await adminReq(writer, 'PATCH', `/work/${workId}`, {
      tone: 's',
      visualKind: 'mockup',
      featured: true,
      hasPage: false,
      sortOrder: 7,
      tags: ['alpha', 'beta'],
      results: [{ value: '3x', label: 'Faster' }],
      gallery: [{ src: 'https://res.cloudinary.com/demo/image.png', alt: 'Screen' }],
      process: [{ title: 'Discover', description: 'Workshops' }],
      techStack: [{ group: 'Backend', items: ['Node'] }],
      sectionHeadings: [{ key: 'results', heading: 'What changed' }],
    });
    expect(full.status).toBe(200);
  });

  afterAll(async () => {
    await adminReq(writer, 'DELETE', `/work/${workId}`);
    await adminReq(writer, 'DELETE', `/work-categories/${categoryId}`);
  });

  it('saving one field keeps every other field and list', async () => {
    const res = await adminReq(writer, 'PATCH', `/work/${workId}`, { heroIntro: 'Only the intro changed.' });
    expect(res.status).toBe(200);
    const w = await getWork();
    expect(w.heroIntro).toBe('Only the intro changed.');
    expect(w).toMatchObject({
      tone: 's',
      visualKind: 'mockup',
      featured: true,
      hasPage: false,
      sortOrder: 7,
    });
    expect(w.categories.map((c: { id: string }) => c.id)).toEqual([categoryId]);
    expect(w.tags).toEqual(['alpha', 'beta']);
    expect(w.results).toHaveLength(1);
    expect(w.gallery).toHaveLength(1);
    expect(w.process).toHaveLength(1);
    expect(w.techStack).toHaveLength(1);
    expect(w.sections).toHaveLength(1);
  });

  it('a list that is sent is still replaced, and [] still clears it', async () => {
    expect((await adminReq(writer, 'PATCH', `/work/${workId}`, { tags: ['gamma'] })).status).toBe(200);
    expect((await getWork()).tags).toEqual(['gamma']);
    expect((await adminReq(writer, 'PATCH', `/work/${workId}`, { tags: [] })).status).toBe(200);
    const w = await getWork();
    expect(w.tags).toEqual([]);
    expect(w.results).toHaveLength(1);
  });

  it('an empty body is a 400, and categoryIds still needs exactly one id', async () => {
    expect((await adminReq(writer, 'PATCH', `/work/${workId}`, {})).status).toBe(400);
    expect((await adminReq(writer, 'PATCH', `/work/${workId}`, { categoryIds: [] })).status).toBe(400);
    expect((await getWork()).categories).toHaveLength(1);
  });

  it('a highlight icon must be a Lucide name', async () => {
    const hl = (icon: string) => ({ highlights: [{ icon, title: 'T', description: 'D' }] });
    expect((await adminReq(writer, 'PATCH', `/work/${workId}`, hl('chat'))).status).toBe(400);
    expect((await adminReq(writer, 'PATCH', `/work/${workId}`, hl('LuRocket'))).status).toBe(200);
    expect((await getWork()).highlights).toEqual([{ icon: 'LuRocket', title: 'T', description: 'D' }]);
  });

  it('saves a heading for all 7 sections, and rejects the same section twice', async () => {
    const keys = ['overview', 'results', 'highlights', 'gallery', 'process', 'tech_stack', 'related'];
    const all = keys.map((key) => ({ key, heading: `Heading ${key}` }));
    expect((await adminReq(writer, 'PATCH', `/work/${workId}`, { sectionHeadings: all })).status).toBe(200);
    expect((await getWork()).sections).toHaveLength(7);
    const twice = [all[0], all[0]];
    expect((await adminReq(writer, 'PATCH', `/work/${workId}`, { sectionHeadings: twice })).status).toBe(400);
  });

  it('renaming a category keeps its status and position', async () => {
    const res = await adminReq(writer, 'PATCH', `/work-categories/${categoryId}`, { name: 'QA renamed' });
    expect(res.status).toBe(200);
    const { data } = await (await adminReq(writer, 'GET', `/work-categories/${categoryId}`)).json();
    expect(data).toMatchObject({ name: 'QA renamed', status: 'published', position: 3 });
    expect((await adminReq(writer, 'PATCH', `/work-categories/${categoryId}`, {})).status).toBe(400);
  });
});
