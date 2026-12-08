CREATE TYPE "public"."solution_section_key" AS ENUM('challenges', 'capabilities', 'process', 'results', 'faqs');--> statement-breakpoint
CREATE TYPE "public"."solution_stat_block" AS ENUM('hero', 'results');--> statement-breakpoint
CREATE TYPE "public"."solution_tone" AS ENUM('p', 's', 't');--> statement-breakpoint
CREATE TABLE "solution_capabilities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"solution_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"icon_url" text,
	"title" varchar(255) NOT NULL,
	"description" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "solution_challenges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"solution_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"title" varchar(255) NOT NULL,
	"description" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "solution_default_process" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"eyebrow" varchar(100),
	"heading" varchar(255),
	"intro" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_solution_default_process_single" CHECK ("solution_default_process"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "solution_default_process_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"position" integer NOT NULL,
	"title" varchar(255) NOT NULL,
	"description" text NOT NULL,
	"duration" varchar(50),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "solution_faqs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"solution_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"question" varchar(500) NOT NULL,
	"answer" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "solution_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(100) NOT NULL,
	"anchor" varchar(100),
	"label" varchar(100) NOT NULL,
	"title" varchar(255) NOT NULL,
	"intro" text NOT NULL,
	"icon_url" text,
	"tone" "solution_tone",
	"stat_label" varchar(100),
	"badge" varchar(100),
	"position" integer NOT NULL,
	"status" "service_status" DEFAULT 'draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "solution_groups_slug_unique" UNIQUE("slug"),
	CONSTRAINT "solution_groups_anchor_unique" UNIQUE("anchor")
);
--> statement-breakpoint
CREATE TABLE "solution_process_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"solution_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"title" varchar(255) NOT NULL,
	"description" text NOT NULL,
	"duration" varchar(50)
);
--> statement-breakpoint
CREATE TABLE "solution_related" (
	"solution_id" uuid NOT NULL,
	"related_id" uuid NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "solution_related_solution_id_related_id_pk" PRIMARY KEY("solution_id","related_id"),
	CONSTRAINT "chk_solution_related_not_self" CHECK ("solution_related"."solution_id" <> "solution_related"."related_id")
);
--> statement-breakpoint
CREATE TABLE "solution_sections" (
	"solution_id" uuid NOT NULL,
	"section_key" "solution_section_key" NOT NULL,
	"eyebrow" varchar(100),
	"heading" varchar(255),
	"intro" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "solution_sections_solution_id_section_key_pk" PRIMARY KEY("solution_id","section_key")
);
--> statement-breakpoint
CREATE TABLE "solution_services" (
	"solution_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "solution_services_solution_id_service_id_pk" PRIMARY KEY("solution_id","service_id")
);
--> statement-breakpoint
CREATE TABLE "solution_stats" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"solution_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"block" "solution_stat_block" NOT NULL,
	"value" varchar(50) NOT NULL,
	"label" varchar(255) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "solutions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(255) NOT NULL,
	"group_id" uuid NOT NULL,
	"group_position" integer DEFAULT 0 NOT NULL,
	"name" varchar(255) NOT NULL,
	"summary" text NOT NULL,
	"icon_url" text,
	"tone" "solution_tone",
	"status" "service_status" DEFAULT 'draft' NOT NULL,
	"published_at" timestamp with time zone,
	"seo_title" varchar(255),
	"seo_description" varchar(320),
	"hero_eyebrow" varchar(255),
	"hero_heading" varchar(255) NOT NULL,
	"hero_intro" text NOT NULL,
	"hero_highlights" text[] DEFAULT '{}'::text[] NOT NULL,
	"use_default_process" boolean DEFAULT true NOT NULL,
	"results_note" text,
	"cta_heading" varchar(255) NOT NULL,
	"cta_text" text NOT NULL,
	"cta_label" varchar(100),
	"cta_href" varchar(500),
	"cta_highlights" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "solutions_slug_unique" UNIQUE("slug"),
	CONSTRAINT "chk_solutions_cta" CHECK (("solutions"."cta_label" IS NULL) = ("solutions"."cta_href" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "solution_capabilities" ADD CONSTRAINT "solution_capabilities_solution_id_solutions_id_fk" FOREIGN KEY ("solution_id") REFERENCES "public"."solutions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "solution_challenges" ADD CONSTRAINT "solution_challenges_solution_id_solutions_id_fk" FOREIGN KEY ("solution_id") REFERENCES "public"."solutions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "solution_faqs" ADD CONSTRAINT "solution_faqs_solution_id_solutions_id_fk" FOREIGN KEY ("solution_id") REFERENCES "public"."solutions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "solution_process_steps" ADD CONSTRAINT "solution_process_steps_solution_id_solutions_id_fk" FOREIGN KEY ("solution_id") REFERENCES "public"."solutions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "solution_related" ADD CONSTRAINT "solution_related_solution_id_solutions_id_fk" FOREIGN KEY ("solution_id") REFERENCES "public"."solutions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "solution_related" ADD CONSTRAINT "solution_related_related_id_solutions_id_fk" FOREIGN KEY ("related_id") REFERENCES "public"."solutions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "solution_sections" ADD CONSTRAINT "solution_sections_solution_id_solutions_id_fk" FOREIGN KEY ("solution_id") REFERENCES "public"."solutions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "solution_services" ADD CONSTRAINT "solution_services_solution_id_solutions_id_fk" FOREIGN KEY ("solution_id") REFERENCES "public"."solutions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "solution_services" ADD CONSTRAINT "solution_services_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "solution_stats" ADD CONSTRAINT "solution_stats_solution_id_solutions_id_fk" FOREIGN KEY ("solution_id") REFERENCES "public"."solutions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "solutions" ADD CONSTRAINT "solutions_group_id_solution_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."solution_groups"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_solution_capabilities_order" ON "solution_capabilities" USING btree ("solution_id","position");--> statement-breakpoint
CREATE INDEX "idx_solution_challenges_order" ON "solution_challenges" USING btree ("solution_id","position");--> statement-breakpoint
CREATE INDEX "idx_solution_default_process_steps_order" ON "solution_default_process_steps" USING btree ("position");--> statement-breakpoint
CREATE INDEX "idx_solution_faqs_order" ON "solution_faqs" USING btree ("solution_id","position");--> statement-breakpoint
CREATE INDEX "idx_solution_groups_position" ON "solution_groups" USING btree ("position");--> statement-breakpoint
CREATE INDEX "idx_solution_process_steps_order" ON "solution_process_steps" USING btree ("solution_id","position");--> statement-breakpoint
CREATE INDEX "idx_solution_related_related" ON "solution_related" USING btree ("related_id");--> statement-breakpoint
CREATE INDEX "idx_solution_services_service" ON "solution_services" USING btree ("service_id");--> statement-breakpoint
CREATE INDEX "idx_solution_stats_order" ON "solution_stats" USING btree ("solution_id","block","position");--> statement-breakpoint
CREATE INDEX "idx_solutions_group_position" ON "solutions" USING btree ("group_id","group_position");--> statement-breakpoint
CREATE INDEX "idx_solutions_status" ON "solutions" USING btree ("status");