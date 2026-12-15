-- The Overview the website showed from its own mock file (src/mocks/serviceCategoryDetails.mock.ts) for the
-- AI agents category, so the live page keeps it once the website reads it from here. Only a category with no
-- Overview yet; the slug is ai-agents-automation on the live site and ai-agents in a fresh database.
INSERT INTO "service_category_intro" ("category_id", "position", "text")
SELECT c."id", v."position", v."text"
FROM "service_categories" c
CROSS JOIN (VALUES
  (0, 'We build AI agents that take on the repetitive work between your customers, your team and your tools, and hand over to a person when judgement matters.'),
  (1, 'Each agent answers from your own approved content, follows the rules you set and works inside the systems you already use, so nothing changes for your customers except faster answers.'),
  (2, 'We start with one process, measure it, and widen the agent''s work only when it has earned it.')
) AS v("position", "text")
WHERE c."slug" IN ('ai-agents-automation', 'ai-agents') AND c."overview_title" IS NULL;
--> statement-breakpoint
INSERT INTO "service_category_fit" ("category_id", "position", "text")
SELECT c."id", v."position", v."text"
FROM "service_categories" c
CROSS JOIN (VALUES
  (0, 'Your team answers the same questions every day'),
  (1, 'Leads wait hours for a first reply'),
  (2, 'Work moves between tools by copy and paste'),
  (3, 'You want automation you can check and control')
) AS v("position", "text")
WHERE c."slug" IN ('ai-agents-automation', 'ai-agents') AND c."overview_title" IS NULL;
--> statement-breakpoint
INSERT INTO "service_category_benefits" ("category_id", "position", "title", "text")
SELECT c."id", v."position", v."title", v."text"
FROM "service_categories" c
CROSS JOIN (VALUES
  (0, 'Faster responses', 'Customers get an accurate answer in seconds, day or night, on your website, WhatsApp or the phone.'),
  (1, 'More qualified leads', 'Agents ask the right questions, score each lead and book the call, so sales only talks to real buyers.'),
  (2, 'Less manual work', 'Multi-step workflows update your CRM, send follow-ups and file requests without anyone copying data.'),
  (3, 'People where it matters', 'Hard or sensitive cases go to your team with the full conversation, so nobody starts from zero.')
) AS v("position", "title", "text")
WHERE c."slug" IN ('ai-agents-automation', 'ai-agents') AND c."overview_title" IS NULL;
--> statement-breakpoint
INSERT INTO "service_category_steps" ("category_id", "position", "title", "text")
SELECT c."id", v."position", v."title", v."text"
FROM "service_categories" c
CROSS JOIN (VALUES
  (0, 'Map the process', 'We sit with your team, map one process end to end and agree what the agent may and may not do.'),
  (1, 'Build a working prototype', 'In about ten days you can try an agent that works on your own content and tools.'),
  (2, 'Test with real cases', 'We run it against real conversations, tune the answers and set the handover rules.'),
  (3, 'Launch and improve', 'We launch, watch the numbers each week and widen what the agent handles as it proves itself.')
) AS v("position", "title", "text")
WHERE c."slug" IN ('ai-agents-automation', 'ai-agents') AND c."overview_title" IS NULL;
--> statement-breakpoint
UPDATE "service_categories"
SET "overview_title" = 'AI agents and automation', "overview_accent" = 'for real work'
WHERE "slug" IN ('ai-agents-automation', 'ai-agents') AND "overview_title" IS NULL;
