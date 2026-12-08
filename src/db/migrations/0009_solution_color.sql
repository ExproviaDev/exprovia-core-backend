-- Solution colours: from three fixed tones to a #RRGGBB colour (like the main services).
-- Old tones become their colour; empty stays empty (the colour then comes from the place).
ALTER TABLE "solution_groups" ADD COLUMN "color" varchar(7);--> statement-breakpoint
UPDATE "solution_groups" SET "color" = CASE "tone"
  WHEN 'p' THEN '#5B3DF5'
  WHEN 's' THEN '#E85F2A'
  WHEN 't' THEN '#0B8F6E'
END;--> statement-breakpoint
ALTER TABLE "solutions" ADD COLUMN "color" varchar(7);--> statement-breakpoint
UPDATE "solutions" SET "color" = CASE "tone"
  WHEN 'p' THEN '#5B3DF5'
  WHEN 's' THEN '#E85F2A'
  WHEN 't' THEN '#0B8F6E'
END;--> statement-breakpoint
ALTER TABLE "solution_groups" DROP COLUMN "tone";--> statement-breakpoint
ALTER TABLE "solutions" DROP COLUMN "tone";--> statement-breakpoint
DROP TYPE "public"."solution_tone";
