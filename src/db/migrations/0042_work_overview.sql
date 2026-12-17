ALTER TABLE "work_items" ADD COLUMN "overview_eyebrow" varchar(80) DEFAULT 'Project overview' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "overview_title" varchar(160) DEFAULT 'What I did on' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "overview_title_accent" varchar(160) DEFAULT 'this project';--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "overview_text" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "overview_case_study_id" uuid;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "overview_case_study_label" varchar(80) DEFAULT 'Read the full case study' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "overview_scope_label" varchar(80) DEFAULT 'Project scope' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "overview_scope_link_label" varchar(80) DEFAULT 'See how it came together' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD CONSTRAINT "work_items_overview_case_study_id_case_studies_id_fk" FOREIGN KEY ("overview_case_study_id") REFERENCES "public"."case_studies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- the text names the project
UPDATE "work_items" SET "overview_text" = 'On ' || "title" || ', I took the project from the first call to launch: the plan, the design, the build and the handover.';--> statement-breakpoint
-- the button starts with the project's own case study, when it has one (the first one made)
UPDATE "work_items" w SET "overview_case_study_id" = (
  SELECT cs."id" FROM "case_studies" cs WHERE cs."work_id" = w."id" ORDER BY cs."created_at", cs."id" LIMIT 1
);
