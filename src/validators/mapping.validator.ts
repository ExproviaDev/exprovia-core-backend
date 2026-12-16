import { z } from 'zod';
import { ENTITY_TYPES } from '../db/schema';
import { paginationQuery } from '../lib/pagination';

const entityType = z.enum(ENTITY_TYPES);
const uuid = z.string().uuid();
// the same id twice would make a bulk count or a reorder ambiguous
const uniqueIds = z
  .array(uuid)
  .min(1)
  .max(1000)
  .refine((ids) => new Set(ids).size === ids.length, 'entityIds must not repeat');

// A page at a time like every admin list (20 unless ?limit=, at most 100), in the website's order.
// ?entityIds=a,b,c: only these (the Add picker asks which of its options are already on the website).
export const mappingListQuery = paginationQuery.extend({
  siteId: uuid,
  entityType: entityType.optional(),
  entityIds: z
    .string()
    .max(4000)
    .transform((v) => v.split(',').filter(Boolean))
    .pipe(z.array(uuid).max(100))
    .optional(),
});

/** ↑ / ↓: swap with the item just before or after it in this website's order */
export const moveSchema = z.object({ direction: z.enum(['up', 'down']) });

export const attachSchema = z.object({
  siteId: uuid,
  entityType,
  entityId: uuid,
  displayOrder: z.number().int().min(0).optional(),
  isFeatured: z.boolean().optional(),
  /** INSIGHT only: on this site's home page */
  isOnHome: z.boolean().optional(),
});

export const bulkAttachSchema = z.object({
  siteId: uuid,
  entityType,
  entityIds: uniqueIds,
});

export const updateMappingSchema = z
  .object({
    displayOrder: z.number().int().min(0).optional(),
    isFeatured: z.boolean().optional(),
    /** INSIGHT only: on this site's home page */
    isOnHome: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Provide displayOrder, isFeatured or isOnHome');

export const reorderSchema = z.object({
  siteId: uuid,
  entityType,
  entityIds: uniqueIds, // in the new order: the first gets displayOrder 1
});
