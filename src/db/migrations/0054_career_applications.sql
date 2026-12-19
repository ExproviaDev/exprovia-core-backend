CREATE TYPE "public"."career_application_event" AS ENUM('created', 'status', 'rating', 'assigned', 'note', 'email_sent', 'cv_downloaded');--> statement-breakpoint
CREATE TYPE "public"."career_application_kind" AS ENUM('job', 'open');--> statement-breakpoint
CREATE TYPE "public"."career_application_status" AS ENUM('new', 'reviewing', 'interview', 'offer', 'hired', 'rejected', 'withdrawn');--> statement-breakpoint
CREATE TABLE "career_application_answers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"question_key" varchar(60) NOT NULL,
	"question_label" varchar(300) NOT NULL,
	"question_type" "career_question_type" NOT NULL,
	"value" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "career_application_emails" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"template" "career_application_status",
	"to_email" varchar(254) NOT NULL,
	"subject" varchar(200) NOT NULL,
	"body" text NOT NULL,
	"sent_by" uuid,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resend_id" varchar(100),
	"error" varchar(500)
);
--> statement-breakpoint
CREATE TABLE "career_application_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_id" uuid,
	"kind" "career_application_event" NOT NULL,
	"from_status" "career_application_status",
	"to_status" "career_application_status",
	"detail" varchar(300)
);
--> statement-breakpoint
CREATE TABLE "career_application_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"author_id" uuid,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "career_applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" varchar(20) NOT NULL,
	"site_id" uuid NOT NULL,
	"kind" "career_application_kind" NOT NULL,
	"job_id" uuid,
	"job_title_at_apply" varchar(200),
	"job_slug_at_apply" varchar(120),
	"full_name" varchar(255) NOT NULL,
	"email" varchar(254) NOT NULL,
	"email_key" varchar(254) NOT NULL,
	"phone" varchar(30),
	"location" varchar(255),
	"linkedin_url" varchar(500),
	"portfolio_url" varchar(500),
	"cover_letter" text,
	"consent_version_id" uuid,
	"consent_at" timestamp with time zone,
	"cv_storage_key" varchar(80) NOT NULL,
	"cv_original_name" varchar(200) NOT NULL,
	"cv_mime" varchar(100) NOT NULL,
	"cv_size" integer NOT NULL,
	"cv_sha256" varchar(64) NOT NULL,
	"cv_deleted_at" timestamp with time zone,
	"status" "career_application_status" DEFAULT 'new' NOT NULL,
	"rating" smallint,
	"assigned_to" uuid,
	"ip_address" varchar(64),
	"user_agent" varchar(500),
	"candidate_notified_at" timestamp with time zone,
	"team_notified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "career_applications_reference_unique" UNIQUE("reference"),
	CONSTRAINT "chk_career_applications_rating" CHECK ("career_applications"."rating" IS NULL OR "career_applications"."rating" BETWEEN 1 AND 5),
	CONSTRAINT "chk_career_applications_kind" CHECK (("career_applications"."kind" = 'open') = ("career_applications"."job_id" IS NULL AND "career_applications"."job_slug_at_apply" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "career_email_templates" (
	"status" "career_application_status" PRIMARY KEY NOT NULL,
	"subject" varchar(200) NOT NULL,
	"body" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid
);
--> statement-breakpoint
CREATE TABLE "career_reference_counters" (
	"year" integer PRIMARY KEY NOT NULL,
	"last_value" bigint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "career_application_answers" ADD CONSTRAINT "career_application_answers_application_id_career_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."career_applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_application_emails" ADD CONSTRAINT "career_application_emails_application_id_career_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."career_applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_application_emails" ADD CONSTRAINT "career_application_emails_sent_by_users_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_application_events" ADD CONSTRAINT "career_application_events_application_id_career_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."career_applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_application_events" ADD CONSTRAINT "career_application_events_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_application_notes" ADD CONSTRAINT "career_application_notes_application_id_career_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."career_applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_application_notes" ADD CONSTRAINT "career_application_notes_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_applications" ADD CONSTRAINT "career_applications_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_applications" ADD CONSTRAINT "career_applications_job_id_career_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."career_jobs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_applications" ADD CONSTRAINT "career_applications_consent_version_id_career_consent_versions_id_fk" FOREIGN KEY ("consent_version_id") REFERENCES "public"."career_consent_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_applications" ADD CONSTRAINT "career_applications_assigned_to_users_id_fk" FOREIGN KEY ("assigned_to") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_email_templates" ADD CONSTRAINT "career_email_templates_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_career_application_answers_app" ON "career_application_answers" USING btree ("application_id","position");--> statement-breakpoint
CREATE INDEX "idx_career_application_emails_app" ON "career_application_emails" USING btree ("application_id","sent_at");--> statement-breakpoint
CREATE INDEX "idx_career_application_events_app" ON "career_application_events" USING btree ("application_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_career_application_notes_app" ON "career_application_notes" USING btree ("application_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_career_applications_site" ON "career_applications" USING btree ("site_id","created_at" DESC NULLS LAST,"id");--> statement-breakpoint
CREATE INDEX "idx_career_applications_job" ON "career_applications" USING btree ("job_id","status","created_at");--> statement-breakpoint
CREATE INDEX "idx_career_applications_email" ON "career_applications" USING btree ("email_key","job_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_career_applications_ip" ON "career_applications" USING btree ("ip_address","created_at");--> statement-breakpoint
CREATE INDEX "idx_career_applications_name_trgm" ON "career_applications" USING gin ("full_name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "idx_career_applications_email_trgm" ON "career_applications" USING gin ("email" gin_trgm_ops);