-- Solutions: no more shared "default process". Every page keeps what it showed: a page that used
-- the default process gets its steps and heading as its own, then the default process goes.
-- Each section gets an on/off switch (enabled), like service sections.
ALTER TABLE "solution_sections" ADD COLUMN "enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
DELETE FROM "solution_process_steps" p USING "solutions" s
  WHERE p."solution_id" = s."id" AND s."use_default_process"
  AND EXISTS (SELECT 1 FROM "solution_default_process_steps");--> statement-breakpoint
INSERT INTO "solution_process_steps" ("solution_id", "position", "title", "description", "duration")
  SELECT s."id", d."position", d."title", d."description", d."duration"
  FROM "solutions" s CROSS JOIN "solution_default_process_steps" d
  WHERE s."use_default_process";--> statement-breakpoint
INSERT INTO "solution_sections" ("solution_id", "section_key", "eyebrow", "heading", "intro")
  SELECT s."id", 'process', h."eyebrow", h."heading", h."intro"
  FROM "solutions" s CROSS JOIN "solution_default_process" h
  WHERE s."use_default_process" AND h."id" = 1
  ON CONFLICT ("solution_id", "section_key") DO UPDATE
  SET "eyebrow" = EXCLUDED."eyebrow", "heading" = EXCLUDED."heading", "intro" = EXCLUDED."intro";--> statement-breakpoint
-- an empty default process showed no process section: keep it hidden (own steps stay, switched off)
INSERT INTO "solution_sections" ("solution_id", "section_key", "enabled")
  SELECT s."id", 'process', false FROM "solutions" s
  WHERE s."use_default_process" AND NOT EXISTS (SELECT 1 FROM "solution_default_process_steps")
  ON CONFLICT ("solution_id", "section_key") DO UPDATE SET "enabled" = false;--> statement-breakpoint
DROP TABLE "solution_default_process" CASCADE;--> statement-breakpoint
DROP TABLE "solution_default_process_steps" CASCADE;--> statement-breakpoint
ALTER TABLE "solutions" DROP COLUMN "use_default_process";
