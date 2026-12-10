ALTER TABLE "work_items" ADD COLUMN "page_published" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "work_items" SET "page_published" = true WHERE "status" = 'published' AND "has_page" = true;
