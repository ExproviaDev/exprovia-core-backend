-- Only live content holds a Featured or home page place: what is a draft or archived now gives it up.
UPDATE "content_site_mappings" AS m SET "is_featured" = false, "is_on_home" = false
FROM "services" AS t
WHERE m."entity_type" = 'SERVICE' AND t."id" = m."entity_id" AND t."status" <> 'published' AND (m."is_featured" OR m."is_on_home");--> statement-breakpoint
UPDATE "content_site_mappings" AS m SET "is_featured" = false, "is_on_home" = false
FROM "service_categories" AS t
WHERE m."entity_type" = 'SERVICE_CATEGORY' AND t."id" = m."entity_id" AND t."status" <> 'published' AND (m."is_featured" OR m."is_on_home");--> statement-breakpoint
UPDATE "content_site_mappings" AS m SET "is_featured" = false, "is_on_home" = false
FROM "case_studies" AS t
WHERE m."entity_type" = 'CASE_STUDY' AND t."id" = m."entity_id" AND t."status" <> 'published' AND (m."is_featured" OR m."is_on_home");--> statement-breakpoint
UPDATE "content_site_mappings" AS m SET "is_featured" = false, "is_on_home" = false
FROM "solution_groups" AS t
WHERE m."entity_type" = 'SOLUTION_GROUP' AND t."id" = m."entity_id" AND t."status" <> 'published' AND (m."is_featured" OR m."is_on_home");--> statement-breakpoint
UPDATE "content_site_mappings" AS m SET "is_featured" = false, "is_on_home" = false
FROM "solutions" AS t
WHERE m."entity_type" = 'SOLUTION' AND t."id" = m."entity_id" AND t."status" <> 'published' AND (m."is_featured" OR m."is_on_home");--> statement-breakpoint
UPDATE "content_site_mappings" AS m SET "is_featured" = false, "is_on_home" = false
FROM "insights" AS t
WHERE m."entity_type" = 'INSIGHT' AND t."id" = m."entity_id" AND t."status" <> 'published' AND (m."is_featured" OR m."is_on_home");--> statement-breakpoint
UPDATE "content_site_mappings" AS m SET "is_featured" = false, "is_on_home" = false
FROM "work_items" AS t
WHERE m."entity_type" = 'WORK' AND t."id" = m."entity_id" AND t."status" <> 'published' AND (m."is_featured" OR m."is_on_home");--> statement-breakpoint
UPDATE "content_site_mappings" AS m SET "is_featured" = false, "is_on_home" = false
FROM "reviews" AS t
WHERE m."entity_type" = 'REVIEW' AND t."id" = m."entity_id" AND t."status" <> 'published' AND (m."is_featured" OR m."is_on_home");
