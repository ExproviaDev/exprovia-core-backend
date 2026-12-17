-- The plugin stage catalog is no longer read anywhere: every project writes its own plugin cards
-- (work_item_integration_groups, copied in 0040). Drop the plugin's link first, then the table.
ALTER TABLE "work_integrations" DROP CONSTRAINT IF EXISTS "work_integrations_group_id_work_integration_groups_id_fk";--> statement-breakpoint
DROP INDEX IF EXISTS "idx_work_integrations_group";--> statement-breakpoint
ALTER TABLE "work_integrations" DROP COLUMN IF EXISTS "group_id";--> statement-breakpoint
DROP TABLE IF EXISTS "work_integration_groups";
