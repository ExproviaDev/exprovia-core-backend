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
	"open_applications" boolean DEFAULT false NOT NULL,
	"hiring_email" varchar(254),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "career_consent_versions" ADD CONSTRAINT "career_consent_versions_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_consent_versions" ADD CONSTRAINT "career_consent_versions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_form_fields" ADD CONSTRAINT "career_form_fields_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_form_settings" ADD CONSTRAINT "career_form_settings_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;