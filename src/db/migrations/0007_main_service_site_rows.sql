-- Main services now show on a website only when they are mapped there (like services),
-- with their own order and featured flag per website. Featured ones are the home page cards.
-- Keep today's sites as they are: a main service with no website rows was on every website,
-- so it gets a row on every website; every row starts featured, in the Main services order.
UPDATE "content_site_mappings" AS x
SET "is_featured" = true, "display_order" = c."position" + 1
FROM "service_categories" AS c
WHERE x."entity_type" = 'SERVICE_CATEGORY' AND x."entity_id" = c."id";
--> statement-breakpoint
INSERT INTO "content_site_mappings" ("site_id", "entity_type", "entity_id", "display_order", "is_featured")
SELECT s."id", 'SERVICE_CATEGORY', c."id", c."position" + 1, true
FROM "sites" AS s
CROSS JOIN "service_categories" AS c
WHERE NOT EXISTS (
  SELECT 1 FROM "content_site_mappings" AS x
  WHERE x."entity_type" = 'SERVICE_CATEGORY' AND x."entity_id" = c."id"
)
ON CONFLICT DO NOTHING;
