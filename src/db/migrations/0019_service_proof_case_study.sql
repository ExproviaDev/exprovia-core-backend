-- A service's case study panel can show one case study: its parts fill whatever the admin left empty.
ALTER TABLE "services" ADD COLUMN "proof_case_study_id" uuid;--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_proof_case_study_id_case_studies_id_fk" FOREIGN KEY ("proof_case_study_id") REFERENCES "public"."case_studies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_services_proof_case_study" ON "services" USING btree ("proof_case_study_id");