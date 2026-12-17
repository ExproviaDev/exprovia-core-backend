CREATE TYPE "public"."work_size" AS ENUM('one_page', 'small', 'medium', 'large', 'enterprise');--> statement-breakpoint
CREATE TYPE "public"."work_tech_role" AS ENUM('platform', 'built_with');--> statement-breakpoint
CREATE TABLE "work_faqs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_id" uuid NOT NULL,
	"question" varchar(255) NOT NULL,
	"answer" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_features" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(100) NOT NULL,
	"name" varchar(150) NOT NULL,
	"icon" varchar(50),
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_features_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "work_integration_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(100) NOT NULL,
	"stage" varchar(120),
	"name" varchar(150) NOT NULL,
	"description" text,
	"icon" varchar(50),
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_integration_groups_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "work_integrations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(100) NOT NULL,
	"name" varchar(150) NOT NULL,
	"logo_src" text,
	"note" text,
	"group_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_integrations_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "work_item_features" (
	"work_id" uuid NOT NULL,
	"feature_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "uniq_work_item_feature" UNIQUE("work_id","feature_id")
);
--> statement-breakpoint
CREATE TABLE "work_item_integrations" (
	"work_id" uuid NOT NULL,
	"integration_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "uniq_work_item_integration" UNIQUE("work_id","integration_id")
);
--> statement-breakpoint
CREATE TABLE "work_item_technologies" (
	"work_id" uuid NOT NULL,
	"technology_id" uuid NOT NULL,
	"role" "work_tech_role" NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "uniq_work_item_technology" UNIQUE("work_id","technology_id")
);
--> statement-breakpoint
CREATE TABLE "work_technologies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(100) NOT NULL,
	"name" varchar(150) NOT NULL,
	"logo_src" text,
	"layer" varchar(120),
	"summary" text,
	"why_used" text,
	"compare_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_technologies_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "work_technology_alternatives" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"technology_id" uuid NOT NULL,
	"name" varchar(120) NOT NULL,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "title" varchar(255);--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "tagline" varchar(255);--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "screenshot_src" text;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "screenshot_alt" text;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "screenshot_width" integer;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "screenshot_height" integer;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "theme" varchar(120);--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "size_from" "work_size";--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "size_to" "work_size";--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "launched_on" date;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "overview" text;--> statement-breakpoint
ALTER TABLE "work_faqs" ADD CONSTRAINT "work_faqs_work_id_work_items_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_integrations" ADD CONSTRAINT "work_integrations_group_id_work_integration_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."work_integration_groups"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_item_features" ADD CONSTRAINT "work_item_features_work_id_work_items_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_item_features" ADD CONSTRAINT "work_item_features_feature_id_work_features_id_fk" FOREIGN KEY ("feature_id") REFERENCES "public"."work_features"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_item_integrations" ADD CONSTRAINT "work_item_integrations_work_id_work_items_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_item_integrations" ADD CONSTRAINT "work_item_integrations_integration_id_work_integrations_id_fk" FOREIGN KEY ("integration_id") REFERENCES "public"."work_integrations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_item_technologies" ADD CONSTRAINT "work_item_technologies_work_id_work_items_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_item_technologies" ADD CONSTRAINT "work_item_technologies_technology_id_work_technologies_id_fk" FOREIGN KEY ("technology_id") REFERENCES "public"."work_technologies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_technology_alternatives" ADD CONSTRAINT "work_technology_alternatives_technology_id_work_technologies_id_fk" FOREIGN KEY ("technology_id") REFERENCES "public"."work_technologies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_work_faqs_order" ON "work_faqs" USING btree ("work_id","position");--> statement-breakpoint
CREATE INDEX "idx_work_integrations_group" ON "work_integrations" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "idx_work_item_features_order" ON "work_item_features" USING btree ("work_id","position");--> statement-breakpoint
CREATE INDEX "idx_work_item_features_feature" ON "work_item_features" USING btree ("feature_id");--> statement-breakpoint
CREATE INDEX "idx_work_item_integrations_order" ON "work_item_integrations" USING btree ("work_id","position");--> statement-breakpoint
CREATE INDEX "idx_work_item_integrations_integration" ON "work_item_integrations" USING btree ("integration_id");--> statement-breakpoint
CREATE INDEX "idx_work_item_tech_order" ON "work_item_technologies" USING btree ("work_id","role","position");--> statement-breakpoint
CREATE INDEX "idx_work_item_tech_tech" ON "work_item_technologies" USING btree ("technology_id");--> statement-breakpoint
CREATE INDEX "idx_work_tech_alt_order" ON "work_technology_alternatives" USING btree ("technology_id","position");--> statement-breakpoint
-- Keep what the old Work items already had: the name, the subtitle, the picture and the date.
UPDATE "work_items" SET
  "title" = "client",
  "tagline" = NULLIF(btrim("sector"), ''),
  "screenshot_src" = COALESCE("hero_cover_src", CASE WHEN "visual_kind" = 'image' THEN "visual_src" END),
  "screenshot_alt" = CASE WHEN "hero_cover_src" IS NOT NULL THEN "hero_cover_alt" WHEN "visual_kind" = 'image' THEN "visual_alt" END,
  "launched_on" = "updated_at_date";--> statement-breakpoint
-- The stages plugins are grouped in, in the order a visitor meets them. Tools in no stage show as "More tools".
INSERT INTO "work_integration_groups" ("slug", "stage", "name", "description", "icon", "position") VALUES
  ('forms-lead-capture', 'Capture enquiries', 'Forms & lead capture', 'Contact, enquiry and sign-up forms.', 'LuClipboardList', 0),
  ('email-crm-partners', 'Follow up', 'Email, CRM & partners', 'Email marketing, CRM, customer messaging and affiliates.', 'LuMail', 1),
  ('testing-conversion', 'Improve conversions', 'Testing & conversion', 'A/B tests, pop-ups and opt-in prompts.', 'LuFlaskConical', 2),
  ('security-privacy', 'Stay safe', 'Security & privacy', 'Firewall, spam protection and cookie consent.', 'LuShieldCheck', 3)
ON CONFLICT ("slug") DO NOTHING;
