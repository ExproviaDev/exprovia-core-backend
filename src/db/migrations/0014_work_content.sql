CREATE TABLE "work_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(100) NOT NULL,
	"name" varchar(150) NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"status" "service_status" DEFAULT 'draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_categories_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "work_item_categories" (
	"work_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "uniq_work_item_category" UNIQUE("work_id","category_id")
);
--> statement-breakpoint
CREATE TABLE "work_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(160) NOT NULL,
	"client" varchar(255) NOT NULL,
	"sector" varchar(255) NOT NULL,
	"tone" varchar(1) DEFAULT 'p' NOT NULL,
	"headline" varchar(255) NOT NULL,
	"summary" text NOT NULL,
	"visual_kind" varchar(20) DEFAULT 'image' NOT NULL,
	"visual_src" text,
	"visual_alt" text,
	"mockup" varchar(50),
	"overlay_title" varchar(255) NOT NULL,
	"overlay_text" text NOT NULL,
	"featured" boolean DEFAULT false NOT NULL,
	"has_page" boolean DEFAULT true NOT NULL,
	"story_label" varchar(150),
	"story_href" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"status" "service_status" DEFAULT 'draft' NOT NULL,
	"updated_at_date" date,
	"seo_title" varchar(255),
	"seo_description" text,
	"hero_eyebrow" varchar(255),
	"hero_intro" text,
	"hero_cover_src" text,
	"hero_cover_alt" text,
	"live_url" text,
	"results_note" text,
	"challenge" text,
	"solution" text,
	"outcome" text,
	"testimonial_quote" text,
	"testimonial_name" varchar(255),
	"testimonial_role" varchar(255),
	"testimonial_avatar_src" text,
	"testimonial_avatar_alt" text,
	"cta_label" varchar(255),
	"cta_href" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_items_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "work_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_id" uuid NOT NULL,
	"value" varchar(80) NOT NULL,
	"label" varchar(255) NOT NULL,
	"detail" text,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_id" uuid NOT NULL,
	"value" varchar(80) NOT NULL,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "work_item_categories" ADD CONSTRAINT "work_item_categories_work_id_work_items_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_item_categories" ADD CONSTRAINT "work_item_categories_category_id_work_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."work_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_results" ADD CONSTRAINT "work_results_work_id_work_items_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_tags" ADD CONSTRAINT "work_tags_work_id_work_items_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_work_category_order" ON "work_item_categories" USING btree ("work_id","position");--> statement-breakpoint
CREATE INDEX "idx_work_items_order" ON "work_items" USING btree ("sort_order");--> statement-breakpoint
CREATE INDEX "idx_work_items_status" ON "work_items" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_work_results_order" ON "work_results" USING btree ("work_id","position");--> statement-breakpoint
CREATE INDEX "idx_work_tags_order" ON "work_tags" USING btree ("work_id","position");