CREATE TABLE "work_item_integration_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_id" uuid NOT NULL,
	"icon" varchar(50),
	"stage" varchar(120),
	"name" varchar(150) NOT NULL,
	"description" text,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "work_item_integrations" ADD COLUMN "group_id" uuid;--> statement-breakpoint
ALTER TABLE "work_item_integrations" ADD COLUMN "title" varchar(150);--> statement-breakpoint
ALTER TABLE "work_item_integrations" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "work_item_integration_groups" ADD CONSTRAINT "work_item_integration_groups_work_id_work_items_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_work_item_integration_groups_order" ON "work_item_integration_groups" USING btree ("work_id","position");--> statement-breakpoint
ALTER TABLE "work_item_integrations" ADD CONSTRAINT "work_item_integrations_group_id_work_item_integration_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."work_item_integration_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- every project gets its own copy of the stages its plugins were in (source_id: which one, for now)
ALTER TABLE "work_item_integration_groups" ADD COLUMN "source_id" uuid;--> statement-breakpoint
INSERT INTO "work_item_integration_groups" ("work_id", "icon", "stage", "name", "description", "position", "source_id")
SELECT DISTINCT wii."work_id", g."icon", g."stage", g."name", g."description", g."position", g."id"
FROM "work_item_integrations" wii
JOIN "work_integrations" i ON i."id" = wii."integration_id"
JOIN "work_integration_groups" g ON g."id" = i."group_id";--> statement-breakpoint
-- plugins in no stage were shown last, as "More tools"
INSERT INTO "work_item_integration_groups" ("work_id", "icon", "stage", "name", "description", "position", "source_id")
SELECT DISTINCT wii."work_id", 'LuSparkles', 'Extend', 'More tools', 'Other features and custom integrations.', 1000000, '00000000-0000-0000-0000-000000000000'::uuid
FROM "work_item_integrations" wii
JOIN "work_integrations" i ON i."id" = wii."integration_id"
WHERE i."group_id" IS NULL;--> statement-breakpoint
-- each plugin goes into its card, with the catalog's name and note as its text
UPDATE "work_item_integrations" wii
SET "group_id" = pg."id", "title" = i."name", "note" = i."note"
FROM "work_integrations" i, "work_item_integration_groups" pg
WHERE i."id" = wii."integration_id"
  AND pg."work_id" = wii."work_id"
  AND pg."source_id" = COALESCE(i."group_id", '00000000-0000-0000-0000-000000000000'::uuid);--> statement-breakpoint
ALTER TABLE "work_item_integration_groups" DROP COLUMN "source_id";--> statement-breakpoint
-- positions: cards 0, 1, 2 … per project; plugins in card order, then their own order
UPDATE "work_item_integration_groups" pg SET "position" = o."n"
FROM (SELECT "id", row_number() OVER (PARTITION BY "work_id" ORDER BY "position", "name") - 1 AS "n" FROM "work_item_integration_groups") o
WHERE o."id" = pg."id";--> statement-breakpoint
UPDATE "work_item_integrations" wii SET "position" = o."n"
FROM (
  SELECT x."work_id", x."integration_id", row_number() OVER (PARTITION BY x."work_id" ORDER BY pg."position", x."position") - 1 AS "n"
  FROM "work_item_integrations" x JOIN "work_item_integration_groups" pg ON pg."id" = x."group_id"
) o
WHERE o."work_id" = wii."work_id" AND o."integration_id" = wii."integration_id";
