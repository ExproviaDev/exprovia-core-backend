CREATE TYPE "public"."insight_block_type" AS ENUM('heading', 'paragraph', 'list', 'callout', 'quote', 'image', 'table', 'code');--> statement-breakpoint
CREATE TABLE "insight_blocks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"insight_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"type" "insight_block_type" NOT NULL,
	"level" smallint,
	"anchor" varchar(120),
	"title" varchar(255),
	"text" text,
	"cite" varchar(255),
	"ordered" boolean,
	"items" text[] DEFAULT '{}'::text[] NOT NULL,
	"image_url" text,
	"image_alt" varchar(255),
	"caption" text,
	"language" varchar(30),
	"code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_insight_block_content" CHECK (CASE "insight_blocks"."type"
        WHEN 'heading' THEN btrim(coalesce("insight_blocks"."text", '')) <> '' AND "insight_blocks"."level" IN (2, 3)
        WHEN 'paragraph' THEN btrim(coalesce("insight_blocks"."text", '')) <> ''
        WHEN 'quote' THEN btrim(coalesce("insight_blocks"."text", '')) <> ''
        WHEN 'callout' THEN btrim(coalesce("insight_blocks"."text", '')) <> ''
        WHEN 'list' THEN cardinality("insight_blocks"."items") > 0
        WHEN 'image' THEN "insight_blocks"."image_url" IS NOT NULL AND btrim(coalesce("insight_blocks"."image_alt", '')) <> ''
        WHEN 'code' THEN btrim(coalesce("insight_blocks"."code", '')) <> ''
        ELSE true
      END)
);
--> statement-breakpoint
CREATE TABLE "insight_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(100) NOT NULL,
	"label" varchar(100) NOT NULL,
	"tag" varchar(100) NOT NULL,
	"color" varchar(7),
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "insight_categories_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "insight_faqs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"insight_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"question" varchar(500) NOT NULL,
	"answer" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "insight_related" (
	"insight_id" uuid NOT NULL,
	"related_id" uuid NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "insight_related_insight_id_related_id_pk" PRIMARY KEY("insight_id","related_id"),
	CONSTRAINT "chk_insight_related_not_self" CHECK ("insight_related"."insight_id" <> "insight_related"."related_id")
);
--> statement-breakpoint
CREATE TABLE "insight_table_rows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"block_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"is_header" boolean DEFAULT false NOT NULL,
	"cells" text[] DEFAULT '{}'::text[] NOT NULL,
	CONSTRAINT "chk_insight_table_cells" CHECK (cardinality("insight_table_rows"."cells") BETWEEN 2 AND 6)
);
--> statement-breakpoint
CREATE TABLE "insights" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(255) NOT NULL,
	"title" varchar(255) NOT NULL,
	"excerpt" text NOT NULL,
	"category_id" uuid NOT NULL,
	"color" varchar(7),
	"cover_url" text,
	"cover_alt" varchar(255),
	"takeaways" text[] DEFAULT '{}'::text[] NOT NULL,
	"read_minutes" smallint,
	"seo_title" varchar(255),
	"seo_description" varchar(320),
	"focus_keyword" varchar(150),
	"keywords" text[] DEFAULT '{}'::text[] NOT NULL,
	"cta_heading" varchar(255),
	"cta_text" text,
	"cta_label" varchar(100),
	"cta_href" varchar(500),
	"status" "service_status" DEFAULT 'draft' NOT NULL,
	"published_at" date,
	"content_updated_at" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "insights_slug_unique" UNIQUE("slug"),
	CONSTRAINT "chk_insights_cta_link" CHECK (("insights"."cta_label" IS NULL) = ("insights"."cta_href" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "insight_blocks" ADD CONSTRAINT "insight_blocks_insight_id_insights_id_fk" FOREIGN KEY ("insight_id") REFERENCES "public"."insights"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_faqs" ADD CONSTRAINT "insight_faqs_insight_id_insights_id_fk" FOREIGN KEY ("insight_id") REFERENCES "public"."insights"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_related" ADD CONSTRAINT "insight_related_insight_id_insights_id_fk" FOREIGN KEY ("insight_id") REFERENCES "public"."insights"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_related" ADD CONSTRAINT "insight_related_related_id_insights_id_fk" FOREIGN KEY ("related_id") REFERENCES "public"."insights"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_table_rows" ADD CONSTRAINT "insight_table_rows_block_id_insight_blocks_id_fk" FOREIGN KEY ("block_id") REFERENCES "public"."insight_blocks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insights" ADD CONSTRAINT "insights_category_id_insight_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."insight_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_insight_blocks_order" ON "insight_blocks" USING btree ("insight_id","position");--> statement-breakpoint
CREATE INDEX "idx_insight_categories_position" ON "insight_categories" USING btree ("position");--> statement-breakpoint
CREATE INDEX "idx_insight_faqs_order" ON "insight_faqs" USING btree ("insight_id","position");--> statement-breakpoint
CREATE INDEX "idx_insight_table_rows_order" ON "insight_table_rows" USING btree ("block_id","position");--> statement-breakpoint
CREATE INDEX "idx_insights_status" ON "insights" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_insights_category" ON "insights" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "idx_insights_published" ON "insights" USING btree ("published_at" DESC NULLS LAST);