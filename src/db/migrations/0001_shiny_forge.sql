CREATE TYPE "public"."user_role" AS ENUM('SUPER_ADMIN', 'CONTENT_WRITER', 'LEAD_MANAGER');--> statement-breakpoint
CREATE TABLE "sites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(255) NOT NULL,
	"slug" varchar(100) NOT NULL,
	"api_key_hash" varchar(64) NOT NULL,
	"api_key_prefix" varchar(20) NOT NULL,
	"allowed_origins" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"revalidation_url" text,
	"revalidation_secret" varchar(255),
	"ai_system_prompt" text DEFAULT '' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sites_slug_unique" UNIQUE("slug"),
	CONSTRAINT "sites_api_key_hash_unique" UNIQUE("api_key_hash")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(255) NOT NULL,
	"password_hash" text NOT NULL,
	"name" varchar(255) NOT NULL,
	"role" "user_role" NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "services" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(255) NOT NULL,
	"title" varchar(255) NOT NULL,
	"short_description" text NOT NULL,
	"full_content_html" text NOT NULL,
	"icon_name" varchar(100),
	"seo_metadata" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "services_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "location_pages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"service_id" uuid NOT NULL,
	"city_slug" varchar(100) NOT NULL,
	"city_name" varchar(100) NOT NULL,
	"country_code" varchar(5) NOT NULL,
	"full_slug" varchar(300) NOT NULL,
	"localized_title" varchar(255) NOT NULL,
	"localized_content_html" text NOT NULL,
	"schema_json" jsonb NOT NULL,
	"seo_metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "location_pages_full_slug_unique" UNIQUE("full_slug")
);
--> statement-breakpoint
CREATE TABLE "case_studies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(255) NOT NULL,
	"client_name" varchar(255) NOT NULL,
	"title" varchar(255) NOT NULL,
	"summary" text NOT NULL,
	"full_content_html" text DEFAULT '' NOT NULL,
	"cover_image" text,
	"metrics" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"seo_metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "case_studies_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "content_site_mappings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"entity_type" varchar(50) NOT NULL,
	"entity_id" uuid NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"is_featured" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "site_sections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"section_type" varchar(30) NOT NULL,
	"section_key" varchar(100) NOT NULL,
	"content" jsonb NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "leads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_site_id" uuid NOT NULL,
	"source_page_url" text NOT NULL,
	"full_name" varchar(255) NOT NULL,
	"email" varchar(255) NOT NULL,
	"phone" varchar(50),
	"message" text NOT NULL,
	"extra_fields" jsonb,
	"status" varchar(50) DEFAULT 'NEW' NOT NULL,
	"third_party_sync_status" varchar(50) DEFAULT 'PENDING' NOT NULL,
	"third_party_logs" jsonb,
	"notified_at" timestamp with time zone,
	"ip_address" varchar(64),
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "revalidation_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"reason" varchar(100) NOT NULL,
	"paths" jsonb NOT NULL,
	"status_code" integer,
	"ok" boolean NOT NULL,
	"error" text,
	"duration_ms" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "location_pages" ADD CONSTRAINT "location_pages_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_site_mappings" ADD CONSTRAINT "content_site_mappings_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_sections" ADD CONSTRAINT "site_sections_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_source_site_id_sites_id_fk" FOREIGN KEY ("source_site_id") REFERENCES "public"."sites"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revalidation_logs" ADD CONSTRAINT "revalidation_logs_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_services_updated" ON "services" USING btree ("updated_at");--> statement-breakpoint
CREATE INDEX "idx_services_title_trgm" ON "services" USING gin ("title" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "idx_service_city" ON "location_pages" USING btree ("service_id","city_slug");--> statement-breakpoint
CREATE INDEX "idx_locations_updated" ON "location_pages" USING btree ("updated_at");--> statement-breakpoint
CREATE INDEX "idx_locations_city_trgm" ON "location_pages" USING gin ("city_name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "idx_locations_slug_trgm" ON "location_pages" USING gin ("full_slug" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "idx_case_studies_updated" ON "case_studies" USING btree ("updated_at");--> statement-breakpoint
CREATE INDEX "idx_case_studies_title_trgm" ON "case_studies" USING gin ("title" gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "uniq_site_entity_mapping" ON "content_site_mappings" USING btree ("site_id","entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "idx_site_type_order" ON "content_site_mappings" USING btree ("site_id","entity_type","display_order");--> statement-breakpoint
CREATE INDEX "idx_entity_lookup" ON "content_site_mappings" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uniq_site_section" ON "site_sections" USING btree ("site_id","section_type","section_key");--> statement-breakpoint
CREATE INDEX "idx_leads_site_status_created" ON "leads" USING btree ("source_site_id","status","created_at");--> statement-breakpoint
CREATE INDEX "idx_leads_site_created" ON "leads" USING btree ("source_site_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_leads_status_created" ON "leads" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "idx_leads_created" ON "leads" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_leads_name_trgm" ON "leads" USING gin ("full_name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "idx_leads_email_trgm" ON "leads" USING gin ("email" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "idx_leads_unfinished" ON "leads" USING btree ("created_at") WHERE "leads"."notified_at" IS NULL OR "leads"."third_party_sync_status" = 'PENDING';--> statement-breakpoint
CREATE INDEX "idx_reval_site_created" ON "revalidation_logs" USING btree ("site_id","created_at");