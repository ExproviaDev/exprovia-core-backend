CREATE TABLE "work_facts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_id" uuid NOT NULL,
	"label" varchar(120) NOT NULL,
	"value" varchar(255) NOT NULL,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_gallery_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_id" uuid NOT NULL,
	"src" text NOT NULL,
	"alt" text NOT NULL,
	"caption" text,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_highlights" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_id" uuid NOT NULL,
	"icon" varchar(50) NOT NULL,
	"title" varchar(255) NOT NULL,
	"description" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_process_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_id" uuid NOT NULL,
	"title" varchar(255) NOT NULL,
	"description" text NOT NULL,
	"duration" varchar(100),
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_related" (
	"work_id" uuid NOT NULL,
	"related_work_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "uniq_work_related" UNIQUE("work_id","related_work_id")
);
--> statement-breakpoint
CREATE TABLE "work_sections" (
	"work_id" uuid NOT NULL,
	"section_key" varchar(30) NOT NULL,
	"eyebrow" varchar(255),
	"heading" varchar(255),
	"intro" text,
	CONSTRAINT "uniq_work_section" UNIQUE("work_id","section_key")
);
--> statement-breakpoint
CREATE TABLE "work_services" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_id" uuid NOT NULL,
	"value" varchar(120) NOT NULL,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_stack_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_id" uuid NOT NULL,
	"value" varchar(100) NOT NULL,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_tech_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_id" uuid NOT NULL,
	"name" varchar(120) NOT NULL,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_tech_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"value" varchar(120) NOT NULL,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "work_facts" ADD CONSTRAINT "work_facts_work_id_work_items_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_gallery_items" ADD CONSTRAINT "work_gallery_items_work_id_work_items_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_highlights" ADD CONSTRAINT "work_highlights_work_id_work_items_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_process_steps" ADD CONSTRAINT "work_process_steps_work_id_work_items_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_related" ADD CONSTRAINT "work_related_work_id_work_items_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_related" ADD CONSTRAINT "work_related_related_work_id_work_items_id_fk" FOREIGN KEY ("related_work_id") REFERENCES "public"."work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_sections" ADD CONSTRAINT "work_sections_work_id_work_items_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_services" ADD CONSTRAINT "work_services_work_id_work_items_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_stack_items" ADD CONSTRAINT "work_stack_items_work_id_work_items_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_tech_groups" ADD CONSTRAINT "work_tech_groups_work_id_work_items_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_tech_items" ADD CONSTRAINT "work_tech_items_group_id_work_tech_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."work_tech_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_work_facts_order" ON "work_facts" USING btree ("work_id","position");--> statement-breakpoint
CREATE INDEX "idx_work_gallery_order" ON "work_gallery_items" USING btree ("work_id","position");--> statement-breakpoint
CREATE INDEX "idx_work_highlights_order" ON "work_highlights" USING btree ("work_id","position");--> statement-breakpoint
CREATE INDEX "idx_work_process_order" ON "work_process_steps" USING btree ("work_id","position");--> statement-breakpoint
CREATE INDEX "idx_work_related_order" ON "work_related" USING btree ("work_id","position");--> statement-breakpoint
CREATE INDEX "idx_work_services_order" ON "work_services" USING btree ("work_id","position");--> statement-breakpoint
CREATE INDEX "idx_work_stack_order" ON "work_stack_items" USING btree ("work_id","position");--> statement-breakpoint
CREATE INDEX "idx_work_tech_groups_order" ON "work_tech_groups" USING btree ("work_id","position");--> statement-breakpoint
CREATE INDEX "idx_work_tech_items_order" ON "work_tech_items" USING btree ("group_id","position");