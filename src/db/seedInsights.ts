import { eq } from 'drizzle-orm';
import { db } from '../config/db';
import {
  contentSiteMappings,
  insightBlocks,
  insightCategories,
  insightFaqs,
  insightTableRows,
  insights,
  TONE_HEX,
} from './schema';

const CATEGORIES = [
  ['ai-agents', 'AI & Agents', 'AI & Agents', 'p'],
  ['automation-integrations', 'Automation & Integrations', 'Automation', 's'],
  ['web-development', 'Web Development', 'Web Development', 't'],
  ['mobile-desktop', 'Mobile & Desktop', 'Mobile & Desktop', 'p'],
  ['saas-product', 'SaaS & Product', 'SaaS', 's'],
  ['engineering-delivery', 'Engineering & Delivery', 'Engineering', 't'],
] as const;
export async function seedInsights(siteIds: string[]) {
  await db
    .insert(insightCategories)
    .values(
      CATEGORIES.map(([slug, label, tag, tone], position) => ({
        slug,
        label,
        tag,
        color: TONE_HEX[tone],
        position,
      })),
    )
    .onConflictDoNothing();
  const cats = await db.select().from(insightCategories);
  const categoryBySlug = new Map(cats.map((x) => [x.slug, x.id]));
  const examples = [
    {
      slug: 'ai-agent-development-process',
      title: 'AI Agent Development: A Practical Process',
      category: 'ai-agents',
      excerpt: 'A practical overview of designing, testing and operating useful AI agents.',
      takeaways: [
        'Start with a measurable task.',
        'Keep tools narrow and observable.',
        'Test failure paths before launch.',
      ],
      blocks: [
        {
          type: 'paragraph',
          text: 'AI agents combine a model with tools, context and an execution loop. The engineering process starts with a clear goal.',
        },
        { type: 'heading', level: 2, text: 'Define the task', anchor: 'define-the-task' },
        {
          type: 'callout',
          title: 'Start small',
          text: 'Choose a task with clear inputs, outputs and a safe fallback.',
        },
        {
          type: 'list',
          ordered: true,
          items: ['Set the **goal** and success measure.', 'Select the smallest useful tool set.'],
        },
        {
          type: 'image',
          imageUrl: 'https://res.cloudinary.com/demo/image/upload/agent-loop.webp',
          imageAlt: 'Diagram of an agent reasoning and using tools',
          caption: 'A short loop makes agent behaviour easier to inspect.',
        },
        {
          type: 'table',
          rows: [
            { isHeader: true, cells: ['Component', 'Purpose'] },
            { isHeader: false, cells: ['Model', 'Interprets the task'] },
            { isHeader: false, cells: ['Tools', 'Performs bounded actions'] },
          ],
        },
        {
          type: 'code',
          language: 'javascript',
          code: 'const result = await agent.run({ goal: "Summarize this report" });',
        },
        {
          type: 'quote',
          text: 'A reliable agent has a clear boundary and a useful fallback.',
          cite: 'Exprovia Team',
        },
      ],
      faqs: [
        {
          question: 'What is AI agent development?',
          answer:
            'It is the design and implementation of software that uses a model and bounded tools to complete a task.',
        },
      ],
    },
    {
      slug: 'openai-api-tutorial',
      title: 'OpenAI API Tutorial: A Practical Starting Point',
      category: 'ai-agents',
      excerpt: 'A concise starting point for connecting an application to a model API.',
      takeaways: [
        'Keep API keys on the server.',
        'Validate inputs and outputs.',
        'Add timeouts and usage limits.',
      ],
      blocks: [
        {
          type: 'paragraph',
          text: 'A model API can add language features to an application. Keep credentials on a trusted server and handle provider errors.',
        },
        {
          type: 'heading',
          level: 2,
          text: 'Make a server-side request',
          anchor: 'make-a-server-side-request',
        },
        {
          type: 'code',
          language: 'javascript',
          code: 'const response = await fetch("https://api.example.com/v1/responses", {\n  method: "POST",\n  headers: { Authorization: `Bearer ${process.env.API_KEY}` },\n  body: JSON.stringify({ input: "Summarize this text" })\n});',
        },
        { type: 'heading', level: 3, text: 'Handle errors', anchor: 'handle-errors' },
        { type: 'list', ordered: false, items: ['Set request timeouts.', 'Avoid logging credentials.'] },
        { type: 'callout', title: null, text: 'Never expose an API key in browser code.' },
        {
          type: 'image',
          imageUrl: 'https://res.cloudinary.com/demo/image/upload/api-request.webp',
          imageAlt: 'Application server sending a request to an API',
          caption: 'Requests should pass through a trusted server.',
        },
        {
          type: 'table',
          rows: [
            { isHeader: true, cells: ['Concern', 'Practice'] },
            { isHeader: false, cells: ['Credentials', 'Store them server-side'] },
            { isHeader: false, cells: ['Failures', 'Use bounded retries'] },
          ],
        },
        { type: 'quote', text: 'Treat model output as untrusted input.', cite: 'Exprovia Team' },
      ],
      faqs: [
        {
          question: 'Should the browser call the model API directly?',
          answer: 'Keep secret API keys on the server and call the provider from a trusted backend.',
        },
      ],
    },
  ];
  let created = 0;
  for (const ex of examples) {
    const categoryId = categoryBySlug.get(ex.category);
    if (!categoryId) continue;
    let [article] = await db.select().from(insights).where(eq(insights.slug, ex.slug)).limit(1);
    if (!article) {
      [article] = await db
        .insert(insights)
        .values({
          slug: ex.slug,
          title: ex.title,
          excerpt: ex.excerpt,
          categoryId,
          takeaways: ex.takeaways,
          status: 'draft',
          ...(ex.slug === 'ai-agent-development-process'
            ? {
                ctaHeading: 'Plan your next AI project',
                ctaText: 'Talk with our team about a practical first step.',
                ctaLabel: 'Talk to our team',
                ctaHref: '/#contact',
              }
            : {}),
        })
        .returning();
      created++;
    }
    if (!article) continue;
    const [existing] = await db
      .select({ id: insightBlocks.id })
      .from(insightBlocks)
      .where(eq(insightBlocks.insightId, article.id))
      .limit(1);
    if (!existing) {
      for (let position = 0; position < ex.blocks.length; position++) {
        const b = ex.blocks[position]!;
        const tableRows = b.type === 'table' ? b.rows : null;
        const { rows, ...data } = b.type === 'table' ? b : { ...b, rows: undefined };
        const [saved] = await db
          .insert(insightBlocks)
          .values({ insightId: article.id, position, ...data } as typeof insightBlocks.$inferInsert)
          .returning({ id: insightBlocks.id });
        if (tableRows && saved)
          await db
            .insert(insightTableRows)
            .values(tableRows.map((row, p) => ({ blockId: saved.id, position: p, ...row })));
      }
      await db
        .insert(insightFaqs)
        .values(ex.faqs.map((faq, position) => ({ insightId: article.id, position, ...faq })))
        .onConflictDoNothing();
    }
    for (const siteId of siteIds)
      await db
        .insert(contentSiteMappings)
        .values({ siteId, entityType: 'INSIGHT', entityId: article.id })
        .onConflictDoNothing();
  }
  return { categories: cats.length, articles: created };
}
