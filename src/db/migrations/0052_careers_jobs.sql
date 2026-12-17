CREATE TYPE "public"."career_closed_reason" AS ENUM('manual', 'expired');--> statement-breakpoint
CREATE TYPE "public"."career_employment" AS ENUM('full_time', 'part_time', 'contract', 'internship');--> statement-breakpoint
CREATE TYPE "public"."career_job_status" AS ENUM('draft', 'published', 'closed', 'archived');--> statement-breakpoint
CREATE TYPE "public"."career_question_type" AS ENUM('text', 'textarea', 'select', 'radio', 'checkbox', 'url', 'number', 'yesno');--> statement-breakpoint
CREATE TYPE "public"."career_salary_unit" AS ENUM('HOUR', 'DAY', 'WEEK', 'MONTH', 'YEAR');--> statement-breakpoint
CREATE TYPE "public"."career_workplace" AS ENUM('remote', 'hybrid', 'on_site');--> statement-breakpoint
ALTER TYPE "public"."user_role" ADD VALUE 'HR';--> statement-breakpoint
CREATE TABLE "career_departments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(100) NOT NULL,
	"label" varchar(120) NOT NULL,
	"tone" varchar(1) DEFAULT 'p' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "career_departments_slug_unique" UNIQUE("slug"),
	CONSTRAINT "chk_career_departments_tone" CHECK ("career_departments"."tone" IN ('p', 's', 't'))
);
--> statement-breakpoint
CREATE TABLE "career_job_about" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"text" varchar(3000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "career_job_nice_to_have" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"text" varchar(2000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "career_job_remote_countries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"country" char(2) NOT NULL,
	CONSTRAINT "uq_career_job_remote_country" UNIQUE("job_id","country")
);
--> statement-breakpoint
CREATE TABLE "career_job_requirements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"text" varchar(2000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "career_job_responsibilities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"text" varchar(2000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "career_job_sites" (
	"job_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "career_job_sites_job_id_site_id_pk" PRIMARY KEY("job_id","site_id")
);
--> statement-breakpoint
CREATE TABLE "career_job_skills" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"text" varchar(60) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "career_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(160) NOT NULL,
	"title" varchar(200) NOT NULL,
	"department_id" uuid NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"location" varchar(200) DEFAULT '' NOT NULL,
	"workplace" "career_workplace" DEFAULT 'remote' NOT NULL,
	"employment" "career_employment" DEFAULT 'full_time' NOT NULL,
	"level" varchar(100) DEFAULT '' NOT NULL,
	"experience" varchar(100) DEFAULT '' NOT NULL,
	"salary" varchar(120),
	"base_salary_currency" char(3),
	"base_salary_min" integer,
	"base_salary_max" integer,
	"base_salary_unit" "career_salary_unit",
	"job_city" varchar(120),
	"job_region" varchar(120),
	"job_country" char(2),
	"posted_at" date,
	"closes_at" date,
	"urgent" boolean DEFAULT false NOT NULL,
	"seo_title" varchar(120),
	"seo_description" varchar(320),
	"status" "career_job_status" DEFAULT 'draft' NOT NULL,
	"published_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"closed_reason" "career_closed_reason",
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "career_jobs_slug_unique" UNIQUE("slug"),
	CONSTRAINT "chk_career_jobs_base_salary" CHECK (("career_jobs"."base_salary_currency" IS NULL AND "career_jobs"."base_salary_min" IS NULL AND "career_jobs"."base_salary_max" IS NULL AND "career_jobs"."base_salary_unit" IS NULL)
        OR ("career_jobs"."base_salary_currency" IS NOT NULL AND "career_jobs"."base_salary_min" IS NOT NULL AND "career_jobs"."base_salary_max" IS NOT NULL AND "career_jobs"."base_salary_unit" IS NOT NULL
            AND "career_jobs"."base_salary_min" >= 0 AND "career_jobs"."base_salary_min" <= "career_jobs"."base_salary_max")),
	CONSTRAINT "chk_career_jobs_dates" CHECK ("career_jobs"."closes_at" IS NULL OR "career_jobs"."posted_at" IS NULL OR "career_jobs"."closes_at" >= "career_jobs"."posted_at")
);
--> statement-breakpoint
CREATE TABLE "career_question_options" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"question_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"label" varchar(200) NOT NULL,
	CONSTRAINT "uq_career_question_option" UNIQUE("question_id","label")
);
--> statement-breakpoint
CREATE TABLE "career_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid,
	"site_id" uuid,
	"position" integer DEFAULT 0 NOT NULL,
	"key" varchar(60) NOT NULL,
	"label" varchar(300) NOT NULL,
	"type" "career_question_type" NOT NULL,
	"required" boolean DEFAULT false NOT NULL,
	"max_length" integer,
	CONSTRAINT "chk_career_questions_owner" CHECK (("career_questions"."job_id" IS NULL) <> ("career_questions"."site_id" IS NULL)),
	CONSTRAINT "chk_career_questions_max_length" CHECK ("career_questions"."max_length" IS NULL OR "career_questions"."max_length" BETWEEN 1 AND 5000)
);
--> statement-breakpoint
ALTER TABLE "career_job_about" ADD CONSTRAINT "career_job_about_job_id_career_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."career_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_job_nice_to_have" ADD CONSTRAINT "career_job_nice_to_have_job_id_career_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."career_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_job_remote_countries" ADD CONSTRAINT "career_job_remote_countries_job_id_career_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."career_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_job_requirements" ADD CONSTRAINT "career_job_requirements_job_id_career_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."career_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_job_responsibilities" ADD CONSTRAINT "career_job_responsibilities_job_id_career_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."career_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_job_sites" ADD CONSTRAINT "career_job_sites_job_id_career_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."career_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_job_sites" ADD CONSTRAINT "career_job_sites_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_job_skills" ADD CONSTRAINT "career_job_skills_job_id_career_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."career_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_jobs" ADD CONSTRAINT "career_jobs_department_id_career_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."career_departments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_jobs" ADD CONSTRAINT "career_jobs_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_jobs" ADD CONSTRAINT "career_jobs_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_question_options" ADD CONSTRAINT "career_question_options_question_id_career_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."career_questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_questions" ADD CONSTRAINT "career_questions_job_id_career_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."career_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_questions" ADD CONSTRAINT "career_questions_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_career_job_about_job" ON "career_job_about" USING btree ("job_id","position");--> statement-breakpoint
CREATE INDEX "idx_career_job_nice_to_have_job" ON "career_job_nice_to_have" USING btree ("job_id","position");--> statement-breakpoint
CREATE INDEX "idx_career_job_requirements_job" ON "career_job_requirements" USING btree ("job_id","position");--> statement-breakpoint
CREATE INDEX "idx_career_job_responsibilities_job" ON "career_job_responsibilities" USING btree ("job_id","position");--> statement-breakpoint
CREATE INDEX "idx_career_job_sites_site" ON "career_job_sites" USING btree ("site_id");--> statement-breakpoint
CREATE INDEX "idx_career_job_skills_job" ON "career_job_skills" USING btree ("job_id","position");--> statement-breakpoint
CREATE INDEX "idx_career_job_skills_text_trgm" ON "career_job_skills" USING gin ("text" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "idx_career_jobs_board" ON "career_jobs" USING btree ("status","posted_at","id");--> statement-breakpoint
CREATE INDEX "idx_career_jobs_department" ON "career_jobs" USING btree ("department_id");--> statement-breakpoint
CREATE INDEX "idx_career_jobs_updated" ON "career_jobs" USING btree ("updated_at");--> statement-breakpoint
CREATE INDEX "idx_career_jobs_title_trgm" ON "career_jobs" USING gin ("title" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "idx_career_question_options_question" ON "career_question_options" USING btree ("question_id","position");--> statement-breakpoint
CREATE INDEX "idx_career_questions_job" ON "career_questions" USING btree ("job_id","position");--> statement-breakpoint
CREATE INDEX "idx_career_questions_site" ON "career_questions" USING btree ("site_id","position");