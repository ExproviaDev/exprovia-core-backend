ALTER TABLE "work_facts" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "work_highlights" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "work_process_steps" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "work_results" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "work_sections" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "work_services" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "work_stack_items" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "work_tech_groups" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "work_tech_items" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "work_facts" CASCADE;--> statement-breakpoint
DROP TABLE "work_highlights" CASCADE;--> statement-breakpoint
DROP TABLE "work_process_steps" CASCADE;--> statement-breakpoint
DROP TABLE "work_results" CASCADE;--> statement-breakpoint
DROP TABLE "work_sections" CASCADE;--> statement-breakpoint
DROP TABLE "work_services" CASCADE;--> statement-breakpoint
DROP TABLE "work_stack_items" CASCADE;--> statement-breakpoint
DROP TABLE "work_tech_groups" CASCADE;--> statement-breakpoint
DROP TABLE "work_tech_items" CASCADE;--> statement-breakpoint
ALTER TABLE "work_items" ALTER COLUMN "summary" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" ALTER COLUMN "title" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "client";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "sector";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "tone";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "headline";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "visual_kind";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "visual_src";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "visual_alt";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "mockup";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "overlay_title";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "overlay_text";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "featured";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "has_page";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "story_label";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "story_href";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "page_published";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "updated_at_date";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "hero_eyebrow";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "hero_intro";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "hero_cover_src";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "hero_cover_alt";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "results_note";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "challenge";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "solution";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "outcome";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "testimonial_quote";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "testimonial_name";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "testimonial_role";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "testimonial_avatar_src";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "testimonial_avatar_alt";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "cta_label";--> statement-breakpoint
ALTER TABLE "work_items" DROP COLUMN "cta_href";