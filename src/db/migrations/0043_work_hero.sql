CREATE TABLE "work_sizes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(100) NOT NULL,
	"name" varchar(150) NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_sizes_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "size_from_id" uuid;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "size_to_id" uuid;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "hero_text" text;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "hero_case_study_label" varchar(80) DEFAULT 'View Case Study' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "hero_live_label" varchar(80) DEFAULT 'Visit Live Site' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "hero_industries_label" varchar(80) DEFAULT 'Industries' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "hero_built_for_label" varchar(80) DEFAULT 'Built for' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "hero_platforms_label" varchar(80) DEFAULT 'Platforms' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "hero_platform_note" text;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "hero_theme_label" varchar(80) DEFAULT 'Theme' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "hero_size_label" varchar(80) DEFAULT 'Project size' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "hero_built_with_label" varchar(80) DEFAULT 'Built with' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "hero_see_all_label" varchar(80) DEFAULT 'See all' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "hero_features_label" varchar(80) DEFAULT 'Features' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD CONSTRAINT "work_items_size_from_id_work_sizes_id_fk" FOREIGN KEY ("size_from_id") REFERENCES "public"."work_sizes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_items" ADD CONSTRAINT "work_items_size_to_id_work_sizes_id_fk" FOREIGN KEY ("size_to_id") REFERENCES "public"."work_sizes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
-- the sizes the old fixed list had, in the same order: the admin can rename, add or reorder them
INSERT INTO "work_sizes" ("slug", "name", "position") VALUES
  ('one_page', 'One Page', 0),
  ('small', 'Small', 1),
  ('medium', 'Medium', 2),
  ('large', 'Large', 3),
  ('enterprise', 'Enterprise', 4);--> statement-breakpoint
-- every project keeps its size (the old columns go in the next migration)
UPDATE "work_items" w SET
  "size_from_id" = (SELECT s."id" FROM "work_sizes" s WHERE s."slug" = w."size_from"::text),
  "size_to_id" = (SELECT s."id" FROM "work_sizes" s WHERE s."slug" = w."size_to"::text);
