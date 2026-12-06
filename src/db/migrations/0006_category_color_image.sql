-- Category color and picture: from fixed choices to a hex color and an image link.
-- Old colors become their hex; the pictures were website drawings, so image_url starts empty.
ALTER TABLE "service_categories" ADD COLUMN "color" varchar(7);--> statement-breakpoint
UPDATE "service_categories" SET "color" = CASE "accent"
  WHEN 'primary' THEN '#5B3DF5'
  WHEN 'secondary' THEN '#E85F2A'
  ELSE '#0B8F6E'
END;--> statement-breakpoint
ALTER TABLE "service_categories" ALTER COLUMN "color" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "service_categories" ADD COLUMN "image_url" text;--> statement-breakpoint
ALTER TABLE "service_categories" DROP COLUMN "accent";--> statement-breakpoint
ALTER TABLE "service_categories" DROP COLUMN "visual";--> statement-breakpoint
DROP TYPE "public"."category_accent";--> statement-breakpoint
DROP TYPE "public"."category_visual";
