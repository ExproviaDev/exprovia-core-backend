-- A case study can name the project (Work item) it is about: the two pages link to each other.
ALTER TABLE "case_studies" ADD COLUMN "work_id" uuid;--> statement-breakpoint
ALTER TABLE "case_studies" ADD CONSTRAINT "case_studies_work_id_work_items_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."work_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_case_studies_work" ON "case_studies" USING btree ("work_id");