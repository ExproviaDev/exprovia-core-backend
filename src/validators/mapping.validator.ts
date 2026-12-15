import { z } from 'zod';
import { ENTITY_TYPES } from '../db/schema';

const entityType = z.enum(ENTITY_TYPES);
const uuid = z.string().uuid();
// the same id twice would make a bulk count or a reorder ambiguous
const uniqueIds = z
  .array(uuid)
  .min(1)
  .max(1000)
  .refine((ids) => new Set(ids).size === ids.length, 'entityIds must not repeat');

// The reorder screen needs many rows at once, so the limit here goes up to 500 (other lists: 100)
export const mappingListQuery = z.object({
  siteId: uuid,
  entityType: entityType.optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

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
