CREATE TABLE "work_workflow_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_id" uuid NOT NULL,
	"icon" varchar(50),
	"title" varchar(150) NOT NULL,
	"description" text,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "workflow_eyebrow" varchar(80) DEFAULT 'Project workflow' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "workflow_title" varchar(160) DEFAULT 'From the first call' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "workflow_title_accent" varchar(160) DEFAULT 'to launch';--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "workflow_intro" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_workflow_steps" ADD CONSTRAINT "work_workflow_steps_work_id_work_items_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_work_workflow_steps_order" ON "work_workflow_steps" USING btree ("work_id","position");--> statement-breakpoint
-- the intro names the project
UPDATE "work_items" SET "workflow_intro" = 'How ' || "title" || ' came together, step by step: every stage from the first conversation to the handover.';--> statement-breakpoint
-- every project starts with the usual steps, to change as it likes
INSERT INTO "work_workflow_steps" ("work_id", "icon", "title", "description", "position")
SELECT w."id", s."icon", s."title", s."description", s."position" FROM "work_items" w CROSS JOIN (VALUES
  ('LuMessageCircle', 'Enquiry & discovery', 'The project started with a conversation about the business: its audience and what the website had to achieve.', 0),
  ('LuFlag', 'Requirements', 'Turned the goals into a clear list of requirements.', 1),
  ('LuFileText', 'Proposal & plan', 'Agreed the scope, timeline and milestones, so every stage had a clear goal and deadline.', 2),
  ('LuLayoutGrid', 'Sitemap & wireframes', 'Mapped the sitemap, page structure and user journeys, and sketched wireframes for the key pages.', 3),
  ('LuPanelsTopLeft', 'UI/UX design', 'Designed the layouts and visual style for every key page, with versions for desktop, tablet and mobile.', 4),
  ('LuCode', 'Development', 'Built the site on the chosen platform and stack.', 5),
  ('LuSparkles', 'Features', 'Implemented the features the site needed.', 6),
  ('LuBlocks', 'Integrations', 'Set up the plugins and integrations.', 7),
  ('LuSearch', 'Content & SEO', 'Added the content and images, and set up page titles, meta descriptions and clean URLs for search engines.', 8),
  ('LuCheck', 'Testing & QA', 'Tested pages, forms and features across browsers and devices, and tuned loading speed before launch.', 9),
  ('LuRocket', 'Launch', 'Took the site live, with the domain, hosting and final checks in place.', 10),
  ('LuUser', 'Handover & support', 'Handed the site over with guidance for the team, and stayed available for support after launch.', 11)
) AS s("icon", "title", "description", "position");
