ALTER TABLE "work_items" ADD COLUMN "faq_eyebrow" varchar(80) DEFAULT 'Project FAQ' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "faq_title" varchar(160) DEFAULT 'Questions about' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "faq_title_accent" varchar(160) DEFAULT 'this project';--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "faq_intro" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "faq_cta_avatar_src" text;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "faq_cta_avatar_alt" varchar(255);--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "faq_cta_title" varchar(160) DEFAULT 'Still have questions?' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "faq_cta_text" text DEFAULT 'Can''t find your answer? Ask me directly.' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "faq_cta_button_label" varchar(80) DEFAULT 'Ask me anything' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "faq_cta_button_href" text DEFAULT '#contact' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "faq_cta_link_label" varchar(80) DEFAULT 'View all FAQs' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ADD COLUMN "faq_cta_link_href" text DEFAULT '/faq';--> statement-breakpoint
-- the intro names the project: write it for the projects already there
UPDATE "work_items" SET "faq_intro" = 'Quick answers on how ' || "title" || ' was built and what it includes.';
