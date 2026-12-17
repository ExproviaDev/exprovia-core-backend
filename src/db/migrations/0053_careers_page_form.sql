CREATE TABLE "career_apply_checklist" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"title" varchar(120) NOT NULL,
	"text" varchar(600) DEFAULT '' NOT NULL,
	"icon" varchar(60) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "career_consent_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	CONSTRAINT "uq_career_consent_version" UNIQUE("site_id","version"),
	CONSTRAINT "chk_career_consent_text" CHECK (length("career_consent_versions"."text") BETWEEN 1 AND 3000)
);
--> statement-breakpoint
CREATE TABLE "career_form_fields" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"name" varchar(30) NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"label" varchar(120) NOT NULL,
	"placeholder" varchar(200) DEFAULT '' NOT NULL,
	"required" boolean DEFAULT false NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"max_length" integer NOT NULL,
	CONSTRAINT "uq_career_form_field" UNIQUE("site_id","name"),
	CONSTRAINT "chk_career_form_fields_name" CHECK ("career_form_fields"."name" IN ('fullName', 'email', 'phone', 'location', 'linkedinUrl', 'portfolioUrl', 'coverLetter')),
	CONSTRAINT "chk_career_form_fields_max" CHECK ("career_form_fields"."max_length" BETWEEN 1 AND 5000),
	CONSTRAINT "chk_career_form_fields_core" CHECK ("career_form_fields"."name" NOT IN ('fullName', 'email') OR ("career_form_fields"."required" AND "career_form_fields"."enabled"))
);
--> statement-breakpoint
CREATE TABLE "career_form_settings" (
	"site_id" uuid PRIMARY KEY NOT NULL,
	"cv_label" varchar(120) DEFAULT '' NOT NULL,
	"cv_hint" varchar(300) DEFAULT '' NOT NULL,
	"success_title" varchar(200) DEFAULT '' NOT NULL,
	"success_text" varchar(600) DEFAULT '' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "career_page_benefits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"title" varchar(120) NOT NULL,
	"text" varchar(600) DEFAULT '' NOT NULL,
	"icon" varchar(60) NOT NULL,
	"tone" varchar(1) DEFAULT 'p' NOT NULL,
	CONSTRAINT "chk_career_page_benefits_tone" CHECK ("career_page_benefits"."tone" IN ('p', 's', 't'))
);
--> statement-breakpoint
CREATE TABLE "career_page_faqs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"question" varchar(300) NOT NULL,
	"answer" varchar(2000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "career_page_gallery" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"image_url" varchar(2000) NOT NULL,
	"image_alt" varchar(300) DEFAULT '' NOT NULL,
	"image_width" integer,
	"image_height" integer,
	"chip_icon" varchar(60),
	"chip_text" varchar(80),
	CONSTRAINT "chk_career_page_gallery_chip" CHECK (("career_page_gallery"."chip_icon" IS NULL) = ("career_page_gallery"."chip_text" IS NULL)),
	CONSTRAINT "chk_career_page_gallery_size" CHECK (("career_page_gallery"."image_width" IS NULL) = ("career_page_gallery"."image_height" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "career_page_process_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"title" varchar(120) NOT NULL,
	"text" varchar(600) DEFAULT '' NOT NULL,
	"focus" varchar(120) DEFAULT '' NOT NULL,
	"icon" varchar(60) NOT NULL,
	"tone" varchar(1) DEFAULT 'p' NOT NULL,
	CONSTRAINT "chk_career_page_process_steps_tone" CHECK ("career_page_process_steps"."tone" IN ('p', 's', 't'))
);
--> statement-breakpoint
CREATE TABLE "career_page_reasons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"title" varchar(120) NOT NULL,
	"text" varchar(600) DEFAULT '' NOT NULL,
	"icon" varchar(60) NOT NULL,
	"tone" varchar(1) DEFAULT 'p' NOT NULL,
	CONSTRAINT "chk_career_page_reasons_tone" CHECK ("career_page_reasons"."tone" IN ('p', 's', 't'))
);
--> statement-breakpoint
CREATE TABLE "career_page_values" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"title" varchar(120) NOT NULL,
	"text" varchar(600) DEFAULT '' NOT NULL,
	"icon" varchar(60) NOT NULL,
	"tone" varchar(1) DEFAULT 'p' NOT NULL,
	CONSTRAINT "chk_career_page_values_tone" CHECK ("career_page_values"."tone" IN ('p', 's', 't'))
);
--> statement-breakpoint
CREATE TABLE "career_pages" (
	"site_id" uuid PRIMARY KEY NOT NULL,
	"seo_title" varchar(120) DEFAULT '' NOT NULL,
	"seo_description" varchar(320) DEFAULT '' NOT NULL,
	"indexable" boolean DEFAULT false NOT NULL,
	"hero_kick_hiring" varchar(120) DEFAULT '' NOT NULL,
	"hero_kick_none" varchar(120) DEFAULT '' NOT NULL,
	"hero_title" varchar(200) DEFAULT '' NOT NULL,
	"hero_title_highlight" varchar(120) DEFAULT '' NOT NULL,
	"hero_text" varchar(600) DEFAULT '' NOT NULL,
	"stats_link_small" varchar(120) DEFAULT '' NOT NULL,
	"stats_link_label" varchar(120) DEFAULT '' NOT NULL,
	"openings_kick" varchar(80) DEFAULT '' NOT NULL,
	"openings_title" varchar(200) DEFAULT '' NOT NULL,
	"openings_text" varchar(600) DEFAULT '' NOT NULL,
	"open_app_enabled" boolean DEFAULT false NOT NULL,
	"open_app_title" varchar(200) DEFAULT '' NOT NULL,
	"open_app_text" varchar(600) DEFAULT '' NOT NULL,
	"open_app_button_label" varchar(60) DEFAULT '' NOT NULL,
	"open_app_email" varchar(254) DEFAULT '' NOT NULL,
	"benefits_kick" varchar(80) DEFAULT '' NOT NULL,
	"benefits_title" varchar(200) DEFAULT '' NOT NULL,
	"benefits_text" varchar(600) DEFAULT '' NOT NULL,
	"why_kick" varchar(80) DEFAULT '' NOT NULL,
	"why_title" varchar(200) DEFAULT '' NOT NULL,
	"why_text" varchar(600) DEFAULT '' NOT NULL,
	"why_image_url" varchar(2000),
	"why_image_alt" varchar(300) DEFAULT '' NOT NULL,
	"why_image_width" integer,
	"why_image_height" integer,
	"why_caption_title" varchar(120) DEFAULT '' NOT NULL,
	"why_caption_text" varchar(300) DEFAULT '' NOT NULL,
	"values_kick" varchar(80) DEFAULT '' NOT NULL,
	"values_title" varchar(200) DEFAULT '' NOT NULL,
	"values_text" varchar(600) DEFAULT '' NOT NULL,
	"process_kick" varchar(80) DEFAULT '' NOT NULL,
	"process_title" varchar(200) DEFAULT '' NOT NULL,
	"process_text" varchar(600) DEFAULT '' NOT NULL,
	"process_finish_title" varchar(120) DEFAULT '' NOT NULL,
	"process_finish_text" varchar(300) DEFAULT '' NOT NULL,
	"faq_kick" varchar(80) DEFAULT '' NOT NULL,
	"faq_title" varchar(200) DEFAULT '' NOT NULL,
	"faq_text" varchar(600) DEFAULT '' NOT NULL,
	"jp_about" varchar(80) DEFAULT '' NOT NULL,
	"jp_responsibilities" varchar(80) DEFAULT '' NOT NULL,
	"jp_requirements" varchar(80) DEFAULT '' NOT NULL,
	"jp_nice_to_have" varchar(80) DEFAULT '' NOT NULL,
	"jp_skills" varchar(80) DEFAULT '' NOT NULL,
	"jp_offer" varchar(80) DEFAULT '' NOT NULL,
	"jp_overview" varchar(80) DEFAULT '' NOT NULL,
	"jp_process" varchar(80) DEFAULT '' NOT NULL,
	"jp_others" varchar(80) DEFAULT '' NOT NULL,
	"apply_kick" varchar(80) DEFAULT '' NOT NULL,
	"apply_title" varchar(200) DEFAULT '' NOT NULL,
	"apply_text" varchar(600) DEFAULT '' NOT NULL,
	"apply_email_note" varchar(300) DEFAULT '' NOT NULL,
	"hiring_email" varchar(254),
	"retention_months" integer DEFAULT 12 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	CONSTRAINT "chk_career_pages_retention" CHECK ("career_pages"."retention_months" BETWEEN 1 AND 60),
	CONSTRAINT "chk_career_pages_why_size" CHECK (("career_pages"."why_image_width" IS NULL) = ("career_pages"."why_image_height" IS NULL) AND coalesce("career_pages"."why_image_width", 1) > 0 AND coalesce("career_pages"."why_image_height", 1) > 0)
);
--> statement-breakpoint
ALTER TABLE "career_apply_checklist" ADD CONSTRAINT "career_apply_checklist_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_consent_versions" ADD CONSTRAINT "career_consent_versions_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_consent_versions" ADD CONSTRAINT "career_consent_versions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_form_fields" ADD CONSTRAINT "career_form_fields_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_form_settings" ADD CONSTRAINT "career_form_settings_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_page_benefits" ADD CONSTRAINT "career_page_benefits_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_page_faqs" ADD CONSTRAINT "career_page_faqs_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_page_gallery" ADD CONSTRAINT "career_page_gallery_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_page_process_steps" ADD CONSTRAINT "career_page_process_steps_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_page_reasons" ADD CONSTRAINT "career_page_reasons_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_page_values" ADD CONSTRAINT "career_page_values_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_pages" ADD CONSTRAINT "career_pages_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_pages" ADD CONSTRAINT "career_pages_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_career_apply_checklist_site" ON "career_apply_checklist" USING btree ("site_id","position");--> statement-breakpoint
CREATE INDEX "idx_career_page_benefits_site" ON "career_page_benefits" USING btree ("site_id","position");--> statement-breakpoint
CREATE INDEX "idx_career_page_faqs_site" ON "career_page_faqs" USING btree ("site_id","position");--> statement-breakpoint
CREATE INDEX "idx_career_page_gallery_site" ON "career_page_gallery" USING btree ("site_id","position");--> statement-breakpoint
CREATE INDEX "idx_career_page_process_steps_site" ON "career_page_process_steps" USING btree ("site_id","position");--> statement-breakpoint
CREATE INDEX "idx_career_page_reasons_site" ON "career_page_reasons" USING btree ("site_id","position");--> statement-breakpoint
CREATE INDEX "idx_career_page_values_site" ON "career_page_values" USING btree ("site_id","position");