-- Only a live article can be the Editor's pick: switch the pick off for every insight that is not
-- published (picks made before the rule). Data only, no schema change.
UPDATE "content_site_mappings" AS m
SET "is_featured" = false
FROM "insights" AS i
WHERE m."entity_type" = 'INSIGHT'
  AND m."entity_id" = i."id"
  AND m."is_featured" = true
  AND i."status" <> 'published';
