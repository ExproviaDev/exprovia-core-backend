CREATE TYPE "public"."case_study_block_type" AS ENUM('facts', 'table', 'workflow', 'comparison', 'timeline', 'paragraph', 'riskMatrix', 'decisions', 'architecture', 'disclosure', 'chatWireframe', 'chatDemo', 'adminPreview', 'video', 'metrics', 'distribution', 'cta');--> statement-breakpoint
CREATE TYPE "public"."case_study_facts_layout" AS ENUM('list', 'cards');--> statement-breakpoint
CREATE TYPE "public"."case_study_item_kind" AS ENUM('fact', 'row', 'milestone', 'risk', 'decision', 'node', 'branches', 'branch', 'side', 'workflow', 'scenario', 'note', 'panel', 'panel_item', 'segment');--> statement-breakpoint
CREATE TYPE "public"."case_study_level" AS ENUM('Low', 'Medium', 'High', 'Critical');--> statement-breakpoint
CREATE TYPE "public"."case_study_side" AS ENUM('before', 'after');--> statement-breakpoint
-- case_studies: typed columns only. Drops the jsonb metrics, the jsonb seo_metadata and the HTML body.
ALTER TABLE "case_studies" RENAME COLUMN "client_name" TO "client";--> statement-breakpoint
ALTER TABLE "case_studies" RENAME COLUMN "title" TO "headline";--> statement-breakpoint
ALTER TABLE "case_studies" RENAME COLUMN "cover_image" TO "cover_url";--> statement-breakpoint
DROP INDEX IF EXISTS "idx_case_studies_title_trgm";--> statement-breakpoint
ALTER TABLE "case_studies" DROP COLUMN "full_content_html";--> statement-breakpoint
ALTER TABLE "case_studies" DROP COLUMN "metrics";--> statement-breakpoint
ALTER TABLE "case_studies" DROP COLUMN "seo_metadata";--> statement-breakpoint
ALTER TABLE "case_studies" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "case_studies" ADD COLUMN "cover_alt" varchar(255);--> statement-breakpoint
ALTER TABLE "case_studies" ADD COLUMN "hero_headline" varchar(255);--> statement-breakpoint
ALTER TABLE "case_studies" ADD COLUMN "hero_eyebrow" varchar(150);--> statement-breakpoint
ALTER TABLE "case_studies" ADD COLUMN "cover_caption" varchar(255);--> statement-breakpoint
ALTER TABLE "case_studies" ADD COLUMN "showcase_title" varchar(255);--> statement-breakpoint
ALTER TABLE "case_studies" ADD COLUMN "showcase_eyebrow" varchar(150);--> statement-breakpoint
ALTER TABLE "case_studies" ADD COLUMN "showcase_intro" text;--> statement-breakpoint
ALTER TABLE "case_studies" ADD COLUMN "status" "service_status" DEFAULT 'draft' NOT NULL;--> statement-breakpoint
ALTER TABLE "case_studies" ADD COLUMN "published_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "idx_case_studies_status" ON "case_studies" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_case_studies_headline_trgm" ON "case_studies" USING gin ("headline" gin_trgm_ops);--> statement-breakpoint
CREATE TABLE "case_study_block_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"block_id" uuid NOT NULL,
	"parent_id" uuid,
	"position" integer NOT NULL,
	"kind" "case_study_item_kind" NOT NULL,
	"label" varchar(255),
	"title" varchar(255),
	"detail" text,
	"when_label" varchar(60),
	"status" varchar(120),
	"amount" numeric(14, 2),
	"side" "case_study_side",
	"steps" text[] DEFAULT '{}'::text[] NOT NULL,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"cells" text[] DEFAULT '{}'::text[] NOT NULL,
	"likelihood" "case_study_level",
	"impact" "case_study_level",
	"severity" "case_study_level",
	"mitigation" text,
	"recovery" text,
	"problem" text,
	"options" text,
	"approach" text,
	"rationale" text,
	"tradeoffs" text,
	"question" text,
	"answer" text,
	"source" text,
	CONSTRAINT "chk_case_study_item_content" CHECK (CASE "case_study_block_items"."kind"
        WHEN 'fact' THEN btrim(coalesce("case_study_block_items"."label", '')) <> '' AND btrim(coalesce("case_study_block_items"."detail", '')) <> ''
        WHEN 'row' THEN cardinality("case_study_block_items"."cells") >= 2
        WHEN 'milestone' THEN btrim(coalesce("case_study_block_items"."title", '')) <> '' AND btrim(coalesce("case_study_block_items"."detail", '')) <> ''
        WHEN 'risk' THEN btrim(coalesce("case_study_block_items"."title", '')) <> '' AND "case_study_block_items"."likelihood" IS NOT NULL AND "case_study_block_items"."likelihood" <> 'Critical'
          AND "case_study_block_items"."impact" IS NOT NULL AND "case_study_block_items"."severity" IS NOT NULL
          AND btrim(coalesce("case_study_block_items"."mitigation", '')) <> '' AND btrim(coalesce("case_study_block_items"."recovery", '')) <> ''
        WHEN 'decision' THEN btrim(coalesce("case_study_block_items"."title", '')) <> '' AND btrim(coalesce("case_study_block_items"."problem", '')) <> '' AND btrim(coalesce("case_study_block_items"."options", '')) <> ''
          AND btrim(coalesce("case_study_block_items"."approach", '')) <> '' AND btrim(coalesce("case_study_block_items"."rationale", '')) <> '' AND btrim(coalesce("case_study_block_items"."tradeoffs", '')) <> ''
        WHEN 'node' THEN btrim(coalesce("case_study_block_items"."title", '')) <> ''
        WHEN 'branch' THEN btrim(coalesce("case_study_block_items"."title", '')) <> ''
        WHEN 'side' THEN "case_study_block_items"."side" IS NOT NULL AND btrim(coalesce("case_study_block_items"."label", '')) <> '' AND cardinality("case_study_block_items"."steps") >= 1
        WHEN 'workflow' THEN btrim(coalesce("case_study_block_items"."label", '')) <> '' AND cardinality("case_study_block_items"."steps") >= 1
        WHEN 'scenario' THEN btrim(coalesce("case_study_block_items"."label", '')) <> '' AND btrim(coalesce("case_study_block_items"."title", '')) <> '' AND btrim(coalesce("case_study_block_items"."question", '')) <> ''
          AND btrim(coalesce("case_study_block_items"."answer", '')) <> '' AND btrim(coalesce("case_study_block_items"."source", '')) <> '' AND cardinality("case_study_block_items"."steps") >= 1
        WHEN 'note' THEN btrim(coalesce("case_study_block_items"."title", '')) <> '' AND btrim(coalesce("case_study_block_items"."detail", '')) <> ''
        WHEN 'panel' THEN btrim(coalesce("case_study_block_items"."title", '')) <> ''
        WHEN 'panel_item' THEN btrim(coalesce("case_study_block_items"."label", '')) <> '' AND btrim(coalesce("case_study_block_items"."status", '')) <> ''
        WHEN 'segment' THEN btrim(coalesce("case_study_block_items"."label", '')) <> '' AND "case_study_block_items"."amount" > 0
        ELSE true
      END),
	CONSTRAINT "chk_case_study_item_parent" CHECK (("case_study_block_items"."parent_id" IS NOT NULL) = ("case_study_block_items"."kind" IN ('branch', 'panel_item')))
);--> statement-breakpoint
CREATE TABLE "case_study_blocks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"section_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"type" "case_study_block_type" NOT NULL,
	"text" text,
	"caption" varchar(255),
	"caption_2" varchar(255),
	"label" varchar(255),
	"title" varchar(255),
	"summary" varchar(255),
	"layout" "case_study_facts_layout",
	"steps" text[] DEFAULT '{}'::text[] NOT NULL,
	"columns" text[] DEFAULT '{}'::text[] NOT NULL,
	"badge_columns" text[] DEFAULT '{}'::text[] NOT NULL,
	"assistant_name" varchar(100),
	"assistant_status" varchar(100),
	"greeting" text,
	"shortcuts" text[] DEFAULT '{}'::text[] NOT NULL,
	"placeholder" varchar(150),
	"badge" varchar(60),
	"src" text,
	"poster" text,
	"description" text,
	CONSTRAINT "chk_case_study_block_content" CHECK (CASE "case_study_blocks"."type"
        WHEN 'paragraph' THEN btrim(coalesce("case_study_blocks"."text", '')) <> ''
        WHEN 'table' THEN btrim(coalesce("case_study_blocks"."caption", '')) <> '' AND cardinality("case_study_blocks"."columns") >= 2
        WHEN 'workflow' THEN btrim(coalesce("case_study_blocks"."label", '')) <> '' AND cardinality("case_study_blocks"."steps") >= 1
        WHEN 'disclosure' THEN btrim(coalesce("case_study_blocks"."summary", '')) <> ''
        WHEN 'chatWireframe' THEN btrim(coalesce("case_study_blocks"."assistant_name", '')) <> '' AND btrim(coalesce("case_study_blocks"."greeting", '')) <> ''
        WHEN 'chatDemo' THEN btrim(coalesce("case_study_blocks"."title", '')) <> '' AND btrim(coalesce("case_study_blocks"."assistant_name", '')) <> ''
        WHEN 'adminPreview' THEN btrim(coalesce("case_study_blocks"."caption", '')) <> ''
        WHEN 'distribution' THEN btrim(coalesce("case_study_blocks"."caption", '')) <> ''
        WHEN 'video' THEN btrim(coalesce("case_study_blocks"."src", '')) <> '' AND btrim(coalesce("case_study_blocks"."poster", '')) <> '' AND btrim(coalesce("case_study_blocks"."label", '')) <> ''
        ELSE true
      END)
);--> statement-breakpoint
CREATE TABLE "case_study_hero_facts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_study_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"label" varchar(80) NOT NULL,
	"value" varchar(150) NOT NULL
);--> statement-breakpoint
CREATE TABLE "case_study_metrics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_study_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"value" varchar(40) NOT NULL,
	"label" varchar(120) NOT NULL,
	"detail" varchar(255)
);--> statement-breakpoint
CREATE TABLE "case_study_phases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_study_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"title" varchar(150) NOT NULL,
	"summary" varchar(255)
);--> statement-breakpoint
CREATE TABLE "case_study_sections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"phase_id" uuid NOT NULL,
	"case_study_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"anchor" varchar(80) NOT NULL,
	"nav_label" varchar(80) NOT NULL,
	"title" varchar(255) NOT NULL,
	"intro" text,
	"aliases" text[] DEFAULT '{}'::text[] NOT NULL,
	"is_demo_target" boolean DEFAULT false NOT NULL,
	CONSTRAINT "chk_case_study_sections_anchor" CHECK ("case_study_sections"."anchor" ~ '^[a-z][a-z0-9-]*$')
);--> statement-breakpoint
CREATE TABLE "case_study_slides" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_study_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"src" text NOT NULL,
	"alt" varchar(255) NOT NULL,
	"title" varchar(120) NOT NULL,
	"caption" text
);--> statement-breakpoint
ALTER TABLE "case_study_block_items" ADD CONSTRAINT "case_study_block_items_block_id_case_study_blocks_id_fk" FOREIGN KEY ("block_id") REFERENCES "public"."case_study_blocks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "case_study_block_items" ADD CONSTRAINT "case_study_block_items_parent_id_case_study_block_items_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."case_study_block_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "case_study_blocks" ADD CONSTRAINT "case_study_blocks_section_id_case_study_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."case_study_sections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "case_study_hero_facts" ADD CONSTRAINT "case_study_hero_facts_case_study_id_case_studies_id_fk" FOREIGN KEY ("case_study_id") REFERENCES "public"."case_studies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "case_study_metrics" ADD CONSTRAINT "case_study_metrics_case_study_id_case_studies_id_fk" FOREIGN KEY ("case_study_id") REFERENCES "public"."case_studies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "case_study_phases" ADD CONSTRAINT "case_study_phases_case_study_id_case_studies_id_fk" FOREIGN KEY ("case_study_id") REFERENCES "public"."case_studies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "case_study_sections" ADD CONSTRAINT "case_study_sections_phase_id_case_study_phases_id_fk" FOREIGN KEY ("phase_id") REFERENCES "public"."case_study_phases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "case_study_sections" ADD CONSTRAINT "case_study_sections_case_study_id_case_studies_id_fk" FOREIGN KEY ("case_study_id") REFERENCES "public"."case_studies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "case_study_slides" ADD CONSTRAINT "case_study_slides_case_study_id_case_studies_id_fk" FOREIGN KEY ("case_study_id") REFERENCES "public"."case_studies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_case_study_block_items_order" ON "case_study_block_items" USING btree ("block_id","parent_id","position");--> statement-breakpoint
CREATE INDEX "idx_case_study_blocks_order" ON "case_study_blocks" USING btree ("section_id","position");--> statement-breakpoint
CREATE INDEX "idx_case_study_hero_facts_order" ON "case_study_hero_facts" USING btree ("case_study_id","position");--> statement-breakpoint
CREATE INDEX "idx_case_study_metrics_order" ON "case_study_metrics" USING btree ("case_study_id","position");--> statement-breakpoint
CREATE INDEX "idx_case_study_phases_order" ON "case_study_phases" USING btree ("case_study_id","position");--> statement-breakpoint
CREATE INDEX "idx_case_study_sections_order" ON "case_study_sections" USING btree ("phase_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_case_study_sections_anchor" ON "case_study_sections" USING btree ("case_study_id","anchor");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_case_study_sections_demo" ON "case_study_sections" USING btree ("case_study_id") WHERE "case_study_sections"."is_demo_target";--> statement-breakpoint
CREATE INDEX "idx_case_study_slides_order" ON "case_study_slides" USING btree ("case_study_id","position");;
