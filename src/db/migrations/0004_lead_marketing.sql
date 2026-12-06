CREATE TABLE "email_suppressions" (
	"email" varchar(255) PRIMARY KEY NOT NULL,
	"reason" varchar(30) NOT NULL,
	"lead_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "company" varchar(255);--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "service_interest" varchar(255);--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "marketing_consent" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "consent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "unsubscribe_token" varchar(64) DEFAULT replace(gen_random_uuid()::text, '-', '') NOT NULL;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "utm_source" varchar(255);--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "utm_medium" varchar(255);--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "utm_campaign" varchar(255);--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "referrer" text;--> statement-breakpoint
ALTER TABLE "email_suppressions" ADD CONSTRAINT "email_suppressions_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_leads_unsubscribe_token" ON "leads" USING btree ("unsubscribe_token");--> statement-breakpoint
CREATE INDEX "idx_leads_email" ON "leads" USING btree ("email");