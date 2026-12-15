import { describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '../src/config/db';
import { KEY_MAIN, publicGet } from './helpers';

/*
 * A category page's Overview: typed tables, sent to the website as `details` in the shape it reads
 * (exprovia-web-frontend src/schemas/serviceCategory.schema.ts, serviceCategoryDetailsSchema).
 */

const get = async (path: string) => {
  const res = await publicGet(path, KEY_MAIN);
  expect(res.status, path).toBe(200);
  return (await res.json()).data;
};

describe('category Overview', () => {
  it('the AI agents category has the Overview the website showed from its mock (migration 0030)', async () => {
    const data = await get('/service-categories/ai-agents');
    expect(data.details).toEqual({
      title: 'AI agents and automation',
      accent: 'for real work',
      intro: [
        expect.stringMatching(/^We build AI agents/),
        expect.stringMatching(/^Each agent answers/),
        "We start with one process, measure it, and widen the agent's work only when it has earned it.",
      ],
      fit: [
        'Your team answers the same questions every day',
        'Leads wait hours for a first reply',
        'Work moves between tools by copy and paste',
        'You want automation you can check and control',
      ],
      benefits: [
        { title: 'Faster responses', text: expect.any(String) },
        { title: 'More qualified leads', text: expect.any(String) },
        { title: 'Less manual work', text: expect.any(String) },
        { title: 'People where it matters', text: expect.any(String) },
      ],
      approach: [
        { title: 'Map the process', text: expect.any(String) },
        { title: 'Build a working prototype', text: expect.any(String) },
        { title: 'Test with real cases', text: expect.any(String) },
        { title: 'Launch and improve', text: expect.any(String) },
      ],
    });
  });

  it('a category without an Overview sends details: null', async () => {
    expect((await get('/service-categories/ai-web-product')).details).toBeNull();
  });

  it('the list endpoints do not carry it (it is for the category page only)', async () => {
    const list = await get('/service-categories');
    for (const c of list) expect(c).not.toHaveProperty('details');
  });

  it('no Overview table has a json or jsonb column', async () => {
    const rows = await db.execute(sql`
      SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name LIKE 'service_categor%'
        AND data_type IN ('jsonb', 'json')`);
    expect([...rows]).toEqual([]);
  });
});
