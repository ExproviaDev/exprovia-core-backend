ALTER TABLE "work_items" ADD COLUMN "page_published" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- a live project keeps its page live
UPDATE "work_items" SET "page_published" = true WHERE "status" = 'published';--> statement-breakpoint
-- there is no Archive any more: an archived project becomes a draft
UPDATE "work_items" SET "status" = 'draft' WHERE "status" = 'archived';
