-- Client reviews (homepage carousel, /reviews). Which website shows one: content_site_mappings, REVIEW.
CREATE TABLE "reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(100) NOT NULL,
	"name" varchar(120) NOT NULL,
	"project" varchar(150),
	"quote" text NOT NULL,
	"rating" smallint NOT NULL,
	"avatar_url" text,
	"tone" varchar(1),
	"status" "service_status" DEFAULT 'draft' NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reviews_slug_unique" UNIQUE("slug"),
	CONSTRAINT "chk_reviews_rating" CHECK ("reviews"."rating" BETWEEN 1 AND 5),
	CONSTRAINT "chk_reviews_tone" CHECK ("reviews"."tone" IS NULL OR "reviews"."tone" IN ('p', 's', 't'))
);
--> statement-breakpoint
CREATE INDEX "idx_reviews_updated" ON "reviews" USING btree ("updated_at");--> statement-breakpoint
CREATE INDEX "idx_reviews_status" ON "reviews" USING btree ("status");