CREATE TABLE "work_project_features" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_id" uuid NOT NULL,
	"icon" varchar(50),
	"name" varchar(150) NOT NULL,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "work_project_features" ADD CONSTRAINT "work_project_features_work_id_work_items_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_work_project_features_order" ON "work_project_features" USING btree ("work_id","position");--> statement-breakpoint
-- every project keeps its features, now written on the project (the catalog goes in the next migration)
INSERT INTO "work_project_features" ("work_id", "icon", "name", "position")
SELECT wf."work_id", f."icon", f."name", wf."position"
FROM "work_item_features" wf JOIN "work_features" f ON f."id" = wf."feature_id";
