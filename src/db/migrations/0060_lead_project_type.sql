ALTER TABLE "leads" ALTER COLUMN "email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "project_type" varchar(100);--> statement-breakpoint
ALTER TABLE "lead_form_settings" ADD COLUMN "project_types" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "lead_form_settings" ADD COLUMN "email_required" boolean DEFAULT true NOT NULL;