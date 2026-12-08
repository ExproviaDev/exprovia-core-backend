CREATE TYPE "public"."category_accent" AS ENUM('primary', 'secondary', 'tertiary');--> statement-breakpoint
CREATE TYPE "public"."category_visual" AS ENUM('agents', 'web', 'commerce', 'integration', 'growth', 'operations');--> statement-breakpoint
CREATE TYPE "public"."chat_sender" AS ENUM('user', 'bot');--> statement-breakpoint
CREATE TYPE "public"."extra_section_after" AS ENUM('hero', 'problems', 'useCases', 'features', 'architecture', 'integrations', 'process', 'engagements', 'trust', 'faq');--> statement-breakpoint
CREATE TYPE "public"."extra_section_type" AS ENUM('cards', 'checklist', 'stats', 'comparison', 'text', 'cta');--> statement-breakpoint
CREATE TYPE "public"."section_background" AS ENUM('plain', 'dotted', 'lavender', 'peach');--> statement-breakpoint
CREATE TYPE "public"."service_card_section" AS ENUM('use_cases', 'features', 'trust');--> statement-breakpoint
CREATE TYPE "public"."service_icon" AS ENUM('chat', 'target', 'connect', 'calendar', 'cart', 'book', 'users', 'globe', 'handoff', 'shield', 'chart', 'spark', 'form', 'lock', 'eye', 'refresh', 'mail', 'search', 'pen', 'code', 'launch', 'database');--> statement-breakpoint
CREATE TYPE "public"."service_media_type" AS ENUM('image', 'video');--> statement-breakpoint
CREATE TYPE "public"."service_section_key" AS ENUM('problems', 'use_cases', 'features', 'architecture', 'integrations', 'process', 'engagements', 'trust', 'faq');--> statement-breakpoint
CREATE TYPE "public"."service_status" AS ENUM('draft', 'published', 'archived');--> statement-breakpoint
CREATE TABLE "service_cards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"service_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"section" "service_card_section" NOT NULL,
	"icon" "service_icon" NOT NULL,
	"title" varchar(255) NOT NULL,
	"description" text NOT NULL,
	"examples" text[] DEFAULT '{}'::text[] NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(100) NOT NULL,
	"name" varchar(255) NOT NULL,
	"tagline" varchar(255) NOT NULL,
	"description" text NOT NULL,
	"card_description" text NOT NULL,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"icon" "service_icon" NOT NULL,
	"accent" "category_accent" NOT NULL,
	"visual" "category_visual" NOT NULL,
	"position" integer NOT NULL,
	"status" "service_status" DEFAULT 'draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_categories_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "service_chat_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scenario_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"sender" "chat_sender" NOT NULL,
	"text" text NOT NULL,
	"chips" text[] DEFAULT '{}'::text[] NOT NULL,
	"card_label" varchar(100),
	"card_title" varchar(255),
	"card_meta" varchar(255),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_chat_card_all_or_none" CHECK (("service_chat_messages"."card_label" IS NULL) = ("service_chat_messages"."card_title" IS NULL) AND ("service_chat_messages"."card_title" IS NULL) = ("service_chat_messages"."card_meta" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "service_chat_scenarios" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"service_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"code" varchar(50) NOT NULL,
	"label" varchar(100) NOT NULL,
	"outcome" text NOT NULL,
	CONSTRAINT "uniq_service_chat_scenarios_code" UNIQUE("service_id","code")
);
--> statement-breakpoint
CREATE TABLE "service_extra_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"extra_section_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"icon" "service_icon",
	"title" varchar(255),
	"description" text,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"value" varchar(50),
	"label" varchar(255),
	"before_text" text,
	"after_text" text,
	"text" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_extra_sections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"service_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"anchor_id" varchar(100) NOT NULL,
	"type" "extra_section_type" NOT NULL,
	"after_section" "extra_section_after" DEFAULT 'trust' NOT NULL,
	"background" "section_background" DEFAULT 'plain' NOT NULL,
	"eyebrow" varchar(255),
	"heading" varchar(255) NOT NULL,
	"intro" text,
	"nav_label" varchar(100),
	"label_before" varchar(100),
	"label_after" varchar(100),
	"link_label" varchar(100),
	"link_href" varchar(500),
	CONSTRAINT "uniq_service_extra_sections_anchor" UNIQUE("service_id","anchor_id")
);
--> statement-breakpoint
CREATE TABLE "service_facts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"service_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"value" varchar(50) NOT NULL,
	"label" varchar(255) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_faqs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"service_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"question" varchar(500) NOT NULL,
	"answer" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_integration_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"service_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"title" varchar(255) NOT NULL,
	"icon" "service_icon" NOT NULL,
	"description" text
);
--> statement-breakpoint
CREATE TABLE "service_integrations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"name" varchar(100) NOT NULL,
	"logo" varchar(100),
	"icon" "service_icon",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"service_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" varchar(255) NOT NULL,
	"badge" varchar(50),
	"price" varchar(100) NOT NULL,
	"timing" varchar(100),
	"description" text,
	"includes" text[] DEFAULT '{}'::text[] NOT NULL,
	"cta_label" varchar(100),
	"cta_href" varchar(500),
	"featured" boolean DEFAULT false NOT NULL,
	CONSTRAINT "chk_service_plans_cta" CHECK (("service_plans"."cta_label" IS NULL) = ("service_plans"."cta_href" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "service_problems" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"service_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"before_text" text NOT NULL,
	"after_text" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_process_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"service_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"title" varchar(255) NOT NULL,
	"icon" "service_icon" NOT NULL,
	"timing" varchar(50) NOT NULL,
	"week_start" smallint,
	"week_end" smallint,
	"description" text NOT NULL,
	"deliverables" text[] DEFAULT '{}'::text[] NOT NULL,
	CONSTRAINT "chk_process_weeks_pair" CHECK (("service_process_steps"."week_start" IS NULL) = ("service_process_steps"."week_end" IS NULL)),
	CONSTRAINT "chk_process_weeks_order" CHECK ("service_process_steps"."week_start" IS NULL OR "service_process_steps"."week_start" <= "service_process_steps"."week_end")
);
--> statement-breakpoint
CREATE TABLE "service_sections" (
	"service_id" uuid NOT NULL,
	"section_key" "service_section_key" NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"eyebrow" varchar(255),
	"heading" varchar(255),
	"intro" text,
	"nav_label" varchar(100),
	"note" text,
	"label_before" varchar(100),
	"label_after" varchar(100),
	"custom_heading" varchar(255),
	"custom_description" text,
	"custom_link_label" varchar(100),
	"custom_link_href" varchar(500),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_sections_service_id_section_key_pk" PRIMARY KEY("service_id","section_key")
);
--> statement-breakpoint
CREATE TABLE "service_stages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"service_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"label" varchar(100) NOT NULL,
	"title" varchar(255) NOT NULL,
	"items" text[] DEFAULT '{}'::text[] NOT NULL
);
--> statement-breakpoint
ALTER TABLE "services" ALTER COLUMN "full_content_html" DROP NOT NULL;--> statement-breakpoint
-- Old icon names that are not in service_icon: map the two known ones, drop the rest
UPDATE "services" SET "icon_name" = CASE
  WHEN "icon_name" = 'server' THEN 'database'
  WHEN "icon_name" = 'sparkles' THEN 'spark'
  WHEN "icon_name" IN ('chat','target','connect','calendar','cart','book','users','globe','handoff','shield','chart','spark','form','lock','eye','refresh','mail','search','pen','code','launch','database') THEN "icon_name"
  ELSE NULL END;--> statement-breakpoint
ALTER TABLE "services" ALTER COLUMN "icon_name" SET DATA TYPE "public"."service_icon" USING "icon_name"::"public"."service_icon";--> statement-breakpoint
ALTER TABLE "services" ALTER COLUMN "seo_metadata" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "status" "service_status" DEFAULT 'draft' NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "published_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "category_id" uuid;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "category_position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "card_points" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "page_published" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "meta_title" varchar(255);--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "meta_description" varchar(320);--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "og_image" text;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "keywords" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "cta_label" varchar(100);--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "cta_href" varchar(500);--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "hero_eyebrow" varchar(255);--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "hero_heading" varchar(255);--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "hero_intro" text;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "hero_primary_label" varchar(100);--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "hero_primary_href" varchar(500);--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "hero_secondary_label" varchar(100);--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "hero_secondary_href" varchar(500);--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "hero_highlights" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "hero_media_type" "service_media_type";--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "hero_media_url" text;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "hero_media_poster" text;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "proof_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "proof_eyebrow" varchar(255);--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "proof_heading" varchar(255);--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "proof_description" text;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "proof_points" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "proof_link_label" varchar(100);--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "proof_link_href" varchar(500);--> statement-breakpoint
ALTER TABLE "service_cards" ADD CONSTRAINT "service_cards_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_chat_messages" ADD CONSTRAINT "service_chat_messages_scenario_id_service_chat_scenarios_id_fk" FOREIGN KEY ("scenario_id") REFERENCES "public"."service_chat_scenarios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_chat_scenarios" ADD CONSTRAINT "service_chat_scenarios_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_extra_items" ADD CONSTRAINT "service_extra_items_extra_section_id_service_extra_sections_id_fk" FOREIGN KEY ("extra_section_id") REFERENCES "public"."service_extra_sections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_extra_sections" ADD CONSTRAINT "service_extra_sections_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_facts" ADD CONSTRAINT "service_facts_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_faqs" ADD CONSTRAINT "service_faqs_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_integration_groups" ADD CONSTRAINT "service_integration_groups_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_integrations" ADD CONSTRAINT "service_integrations_group_id_service_integration_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."service_integration_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_plans" ADD CONSTRAINT "service_plans_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_problems" ADD CONSTRAINT "service_problems_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_process_steps" ADD CONSTRAINT "service_process_steps_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_sections" ADD CONSTRAINT "service_sections_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_stages" ADD CONSTRAINT "service_stages_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_service_cards_order" ON "service_cards" USING btree ("service_id","section","position");--> statement-breakpoint
CREATE INDEX "idx_service_categories_position" ON "service_categories" USING btree ("position");--> statement-breakpoint
CREATE INDEX "idx_service_chat_messages_order" ON "service_chat_messages" USING btree ("scenario_id","position");--> statement-breakpoint
CREATE INDEX "idx_service_chat_scenarios_order" ON "service_chat_scenarios" USING btree ("service_id","position");--> statement-breakpoint
CREATE INDEX "idx_service_extra_items_order" ON "service_extra_items" USING btree ("extra_section_id","position");--> statement-breakpoint
CREATE INDEX "idx_service_extra_sections_order" ON "service_extra_sections" USING btree ("service_id","position");--> statement-breakpoint
CREATE INDEX "idx_service_facts_order" ON "service_facts" USING btree ("service_id","position");--> statement-breakpoint
CREATE INDEX "idx_service_faqs_order" ON "service_faqs" USING btree ("service_id","position");--> statement-breakpoint
CREATE INDEX "idx_service_integration_groups_order" ON "service_integration_groups" USING btree ("service_id","position");--> statement-breakpoint
CREATE INDEX "idx_service_integrations_order" ON "service_integrations" USING btree ("group_id","position");--> statement-breakpoint
CREATE INDEX "idx_service_plans_order" ON "service_plans" USING btree ("service_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "uniq_service_plans_featured" ON "service_plans" USING btree ("service_id") WHERE "service_plans"."featured";--> statement-breakpoint
CREATE INDEX "idx_service_problems_order" ON "service_problems" USING btree ("service_id","position");--> statement-breakpoint
CREATE INDEX "idx_service_process_steps_order" ON "service_process_steps" USING btree ("service_id","position");--> statement-breakpoint
CREATE INDEX "idx_service_stages_order" ON "service_stages" USING btree ("service_id","position");--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_category_id_service_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."service_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_services_status" ON "services" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_services_category_position" ON "services" USING btree ("category_id","category_position");--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "chk_services_hero_primary" CHECK (("services"."hero_primary_label" IS NULL) = ("services"."hero_primary_href" IS NULL));--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "chk_services_hero_secondary" CHECK (("services"."hero_secondary_label" IS NULL) = ("services"."hero_secondary_href" IS NULL));--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "chk_services_hero_media" CHECK (("services"."hero_media_type" IS NULL) = ("services"."hero_media_url" IS NULL));--> statement-breakpoint
-- The 6 main services (text from the site's service catalog)
INSERT INTO "service_categories" ("slug", "name", "tagline", "description", "card_description", "tags", "icon", "accent", "visual", "position", "status") VALUES
  ('ai-agents', 'AI Agents & Automation', 'Automate the work that slows your team down.', 'Chatbots, voice agents and multi-step workflows that answer customers, qualify leads and follow up automatically, working from your own knowledge and handing over to a person when it matters.', 'Chatbots, voice agents and multi-step workflows that answer customers, qualify leads, book meetings and follow up automatically. Every agent works from your own knowledge and tools, and hands over to a person whenever a decision really matters.', ARRAY['AI Chatbots','Voice Agents','Workflows'], 'chat', 'primary', 'agents', 0, 'published'),
  ('ai-web-product', 'AI Web & Product', 'Build digital products that work smarter.', 'Fast, modern websites, web apps and SaaS products with AI features built in from day one, on WordPress, Shopify or custom Next.js.', 'Fast, modern websites, web apps and SaaS MVPs designed with AI features from day one — smart search, personalised content and built-in assistants. We build on WordPress, Shopify or custom Next.js, depending on what fits your business.', ARRAY['AI Websites','WordPress','SaaS & MVP'], 'code', 'secondary', 'web', 1, 'published'),
  ('ai-commerce', 'AI Commerce', 'Turn more visits into customers.', 'Intelligent shopping experiences on Shopify and WooCommerce, from product discovery to order questions and store operations.', 'WooCommerce and Shopify stores that help shoppers find the right product, recommend what to buy next and answer questions about orders and returns. The result is higher basket value and far fewer support tickets.', ARRAY['Shopping Assistant','Smart Search','Upsell'], 'cart', 'tertiary', 'commerce', 2, 'published'),
  ('ai-integration-data', 'AI Integration & Data', 'Make your systems work as one.', 'Connect language models to your CRM, ERP, documents and databases securely, so scattered information becomes answers your team can act on.', 'Connect large language models to your CRM, ERP, documents and databases securely. We build MCP servers, API integrations and document AI that turn scattered information into answers your team can act on.', ARRAY['LLM APIs','MCP','CRM & ERP'], 'connect', 'primary', 'integration', 3, 'published'),
  ('ai-growth-search', 'AI Growth & Search', 'Be found. Be chosen. Grow.', 'Get found in Google and in AI answers, then convert more of your visitors with conversion design, content and AI lead scoring.', 'Get found in Google and in AI answers, then convert more of the visitors you get. We combine technical SEO, answer-engine optimisation, conversion design and AI lead scoring into one growth system.', ARRAY['SEO & AEO','CRO','Lead Scoring'], 'chart', 'secondary', 'growth', 4, 'published'),
  ('ai-strategy-ops', 'AI Strategy & Ops', 'Make AI a lasting advantage.', 'Start with a clear plan and keep improving after launch, with the security, monitoring and cost controls that keep AI accurate, safe and affordable.', 'Start with a clear plan and keep improving after launch. Discovery workshops, security guardrails, monitoring and token-cost tuning make sure your AI systems stay accurate, safe and affordable over time.', ARRAY['Strategy','Guardrails','LLMOps'], 'shield', 'tertiary', 'operations', 5, 'published');--> statement-breakpoint
-- Move the old data into the new columns. Every old service starts as a draft.
UPDATE "services" SET
  "category_id" = (SELECT "id" FROM "service_categories" WHERE "slug" = CASE "services"."slug"
      WHEN 'ai-automation' THEN 'ai-agents'
      WHEN 'cloud-architecture' THEN 'ai-integration-data'
      ELSE 'ai-web-product' END),
  "meta_title" = left(COALESCE(NULLIF("seo_metadata"->>'metaTitle', ''), "title"), 255),
  "meta_description" = left(COALESCE(NULLIF("seo_metadata"->>'metaDescription', ''), "short_description"), 320),
  "og_image" = NULLIF("seo_metadata"->>'ogImage', ''),
  "keywords" = CASE WHEN jsonb_typeof("seo_metadata"->'keywords') = 'array'
      THEN ARRAY(SELECT jsonb_array_elements_text("seo_metadata"->'keywords')) ELSE '{}'::text[] END,
  "hero_heading" = "title",
  "hero_intro" = "short_description",
  "cta_label" = 'Book a free consultation',
  "cta_href" = '/#contact',
  "status" = 'draft';--> statement-breakpoint
-- Card order inside each category: oldest first, from 0
UPDATE "services" SET "category_position" = o."pos"
FROM (SELECT "id", row_number() OVER (PARTITION BY "category_id" ORDER BY "created_at", "id") - 1 AS "pos" FROM "services") o
WHERE "services"."id" = o."id";--> statement-breakpoint
ALTER TABLE "services" ALTER COLUMN "category_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ALTER COLUMN "meta_title" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ALTER COLUMN "meta_description" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ALTER COLUMN "cta_label" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ALTER COLUMN "cta_href" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ALTER COLUMN "hero_heading" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ALTER COLUMN "hero_intro" SET NOT NULL;
