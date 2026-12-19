CREATE TYPE "public"."career_salary_type" AS ENUM('none', 'amount', 'amount_negotiable', 'negotiable', 'competitive');--> statement-breakpoint
ALTER TABLE "career_jobs" ADD COLUMN "salary_type" "career_salary_type" DEFAULT 'none' NOT NULL;--> statement-breakpoint
UPDATE "career_jobs" SET "salary_type" = 'amount' WHERE "base_salary_currency" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "career_jobs" ADD CONSTRAINT "chk_career_jobs_salary_type" CHECK (("career_jobs"."salary_type" IN ('amount', 'amount_negotiable')) = ("career_jobs"."base_salary_currency" IS NOT NULL));