CREATE TABLE "service_category_benefits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"title" varchar(150) NOT NULL,
	"text" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_category_fit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"text" varchar(255) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_category_intro" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"text" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_category_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"title" varchar(150) NOT NULL,
	"text" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "service_categories" ADD COLUMN "overview_title" varchar(255);--> statement-breakpoint
ALTER TABLE "service_categories" ADD COLUMN "overview_accent" varchar(255);--> statement-breakpoint
ALTER TABLE "service_category_benefits" ADD CONSTRAINT "service_category_benefits_category_id_service_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."service_categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_category_fit" ADD CONSTRAINT "service_category_fit_category_id_service_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."service_categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_category_intro" ADD CONSTRAINT "service_category_intro_category_id_service_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."service_categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_category_steps" ADD CONSTRAINT "service_category_steps_category_id_service_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."service_categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_service_category_benefits_order" ON "service_category_benefits" USING btree ("category_id","position");--> statement-breakpoint
CREATE INDEX "idx_service_category_fit_order" ON "service_category_fit" USING btree ("category_id","position");--> statement-breakpoint
CREATE INDEX "idx_service_category_intro_order" ON "service_category_intro" USING btree ("category_id","position");--> statement-breakpoint
CREATE INDEX "idx_service_category_steps_order" ON "service_category_steps" USING btree ("category_id","position");