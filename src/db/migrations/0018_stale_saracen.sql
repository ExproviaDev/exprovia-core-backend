ALTER TABLE "lead_form_settings" ADD COLUMN "service_category_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
INSERT INTO "lead_form_settings" ("site_id", "service_category_ids")
SELECT mappings."site_id", jsonb_agg(categories."id"::text ORDER BY mappings."display_order", categories."position", categories."name")
FROM "content_site_mappings" AS mappings
INNER JOIN "service_categories" AS categories ON categories."id" = mappings."entity_id"
WHERE mappings."entity_type" = 'SERVICE_CATEGORY'
	AND categories."status" = 'published'
	AND categories."lead_form_enabled" = true
GROUP BY mappings."site_id"
ON CONFLICT ("site_id") DO UPDATE
SET "service_category_ids" = EXCLUDED."service_category_ids";--> statement-breakpoint
ALTER TABLE "service_categories" DROP COLUMN "lead_form_enabled";
