-- Only a live article can be on a home page: switch off the home page for every insight that is not
-- published (rows switched on before unpublishing turned it off by itself). Data only, no schema change.
UPDATE "content_site_mappings" AS m
SET "is_on_home" = false
FROM "insights" AS i
WHERE m."entity_type" = 'INSIGHT'
  AND m."entity_id" = i."id"
  AND m."is_on_home" = true
  AND i."status" <> 'published';
