-- Client reviews (homepage carousel, /reviews). Which website shows one: content_site_mappings, REVIEW.
CREATE TABLE "reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(120) NOT NULL,
	"work_id" uuid,
	"quote" text NOT NULL,
	"rating" smallint NOT NULL,
	"avatar_url" text,
	"color" varchar(7),
	"status" "service_status" DEFAULT 'draft' NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_reviews_rating" CHECK ("reviews"."rating" BETWEEN 1 AND 5),
	CONSTRAINT "chk_reviews_color" CHECK ("reviews"."color" IS NULL OR "reviews"."color" ~ '^#[0-9A-F]{6}$')
);
--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_work_id_work_items_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."work_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_reviews_updated" ON "reviews" USING btree ("updated_at");--> statement-breakpoint
CREATE INDEX "idx_reviews_status" ON "reviews" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_reviews_work" ON "reviews" USING btree ("work_id");