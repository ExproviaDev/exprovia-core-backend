CREATE TABLE "lead_form_settings" (
	"site_id" uuid PRIMARY KEY NOT NULL,
	"budget_options" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "service_categories" ADD COLUMN "lead_form_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "goal" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "budget" varchar(255);--> statement-breakpoint
ALTER TABLE "lead_form_settings" ADD CONSTRAINT "lead_form_settings_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;