CREATE TABLE "career_application_email_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"name" varchar(200) NOT NULL,
	"mime" varchar(100) NOT NULL,
	"size" integer NOT NULL,
	"storage_key" varchar(80) NOT NULL,
	CONSTRAINT "career_application_email_files_storage_key_unique" UNIQUE("storage_key")
);
--> statement-breakpoint
ALTER TABLE "career_application_emails" ALTER COLUMN "template" SET DATA TYPE varchar(80);--> statement-breakpoint
UPDATE "career_application_emails" SET "template" = initcap("template");--> statement-breakpoint
ALTER TABLE "career_email_templates" DROP CONSTRAINT "career_email_templates_pkey";--> statement-breakpoint
ALTER TABLE "career_email_templates" ALTER COLUMN "status" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "career_email_templates" ADD COLUMN "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "career_email_templates" ADD COLUMN "name" varchar(80);--> statement-breakpoint
ALTER TABLE "career_application_email_files" ADD CONSTRAINT "career_application_email_files_email_id_career_application_emails_id_fk" FOREIGN KEY ("email_id") REFERENCES "public"."career_application_emails"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_career_application_email_files_email" ON "career_application_email_files" USING btree ("email_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_career_email_templates_name" ON "career_email_templates" USING btree (lower("name"));--> statement-breakpoint
ALTER TABLE "career_email_templates" ADD CONSTRAINT "career_email_templates_status_unique" UNIQUE("status");--> statement-breakpoint
ALTER TABLE "career_email_templates" ADD CONSTRAINT "chk_career_email_templates_kind" CHECK (("career_email_templates"."status" IS NULL) <> ("career_email_templates"."name" IS NULL));