import { pgTable, uuid, varchar, text, jsonb, index } from 'drizzle-orm/pg-core';
import { createdAt, updatedAt, type SeoMetadata } from './_shared';
import { services } from './services';

/**
 * City pages: not used for now. Their routes, admin page and seed were taken out; the table stays,
 * with its rows, so the work can start again later without losing them. Nothing reads or writes it.
 */
export const locationPages = pgTable(
  'location_pages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    serviceId: uuid('service_id')
      .notNull()
      .references(() => services.id, { onDelete: 'cascade' }),
    citySlug: varchar('city_slug', { length: 100 }).notNull(),
    cityName: varchar('city_name', { length: 100 }).notNull(),
    countryCode: varchar('country_code', { length: 5 }).notNull(),
    fullSlug: varchar('full_slug', { length: 300 }).notNull().unique(),
    localizedTitle: varchar('localized_title', { length: 255 }).notNull(),
    localizedContentHtml: text('localized_content_html').notNull(),
    schemaJson: jsonb('schema_json').$type<Record<string, unknown>>().notNull(),
    seoMetadata: jsonb('seo_metadata').$type<SeoMetadata>(), // nullable → service SEO fallback
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('idx_service_city').on(t.serviceId, t.citySlug), // ?serviceId= filter + service delete
    index('idx_locations_updated').on(t.updatedAt), // admin list default sort
    index('idx_locations_city_trgm').using('gin', t.cityName.op('gin_trgm_ops')), // ?q= search
    index('idx_locations_slug_trgm').using('gin', t.fullSlug.op('gin_trgm_ops')), // ?q= search
  ],
);

export type LocationPage = typeof locationPages.$inferSelect;
