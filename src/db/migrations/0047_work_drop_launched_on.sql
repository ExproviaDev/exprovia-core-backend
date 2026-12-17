-- a project that had a date keeps it: "Newest" now sorts by created_at
UPDATE "work_items" SET "created_at" = "launched_on"::timestamptz WHERE "launched_on" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "launched_on";