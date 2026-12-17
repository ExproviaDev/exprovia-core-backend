CREATE TABLE "work_item_technology_alternatives" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_id" uuid NOT NULL,
	"technology_id" uuid NOT NULL,
	"name" varchar(120) NOT NULL,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "work_item_technologies" ADD COLUMN "layer" varchar(120);--> statement-breakpoint
ALTER TABLE "work_item_technologies" ADD COLUMN "summary" text;--> statement-breakpoint
ALTER TABLE "work_item_technologies" ADD COLUMN "why_used" text;--> statement-breakpoint
ALTER TABLE "work_item_technologies" ADD COLUMN "compare_note" text;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "stack_eyebrow" varchar(80) DEFAULT 'Tech stack' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "stack_title" varchar(160) DEFAULT 'What it is built with,' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "stack_title_accent" varchar(160) DEFAULT 'and why';--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "stack_intro" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_item_technology_alternatives" ADD CONSTRAINT "work_item_technology_alternatives_work_id_work_items_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_item_technology_alternatives" ADD CONSTRAINT "work_item_technology_alternatives_technology_id_work_technologies_id_fk" FOREIGN KEY ("technology_id") REFERENCES "public"."work_technologies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_work_item_tech_alt_order" ON "work_item_technology_alternatives" USING btree ("work_id","technology_id","position");--> statement-breakpoint
-- the intro names the project
UPDATE "work_items" SET "stack_intro" = 'Every layer behind ' || "title" || ', from the foundation up: what each one does and why it was the right fit over the usual alternatives.';--> statement-breakpoint
-- every project starts with the catalog's text for the technologies it already has
UPDATE "work_item_technologies" AS wit SET "layer" = t."layer", "summary" = t."summary", "why_used" = t."why_used", "compare_note" = t."compare_note" FROM "work_technologies" AS t WHERE t."id" = wit."technology_id";--> statement-breakpoint
INSERT INTO "work_item_technology_alternatives" ("work_id", "technology_id", "name", "position") SELECT wit."work_id", a."technology_id", a."name", a."position" FROM "work_item_technologies" AS wit JOIN "work_technology_alternatives" AS a ON a."technology_id" = wit."technology_id";
