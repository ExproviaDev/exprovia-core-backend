ALTER TABLE "work_items" ADD COLUMN "plugins_eyebrow" varchar(80) DEFAULT 'Plugins & integrations' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "plugins_title" varchar(160) DEFAULT 'What each tool does on' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "plugins_title_accent" varchar(160);--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "plugins_intro" text DEFAULT 'Every tool on the site, in the order a visitor meets them: from the pages they see to what keeps the site measured, fast and safe.' NOT NULL;--> statement-breakpoint
-- the coloured line of the heading is the project's name
UPDATE "work_items" SET "plugins_title_accent" = "title";
