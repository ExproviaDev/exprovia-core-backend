import { and, asc, eq, inArray } from 'drizzle-orm';
import { db } from '../config/db';
import { contentSiteMappings, leadFormSettings, serviceCategories } from '../db/schema';

export const NOT_SURE_OPTION = { value: 'not-sure-yet', label: 'Not sure yet' } as const;

export async function getLeadFormOptions(siteId: string) {
  const [settings] = await db
    .select({
      serviceCategoryIds: leadFormSettings.serviceCategoryIds,
      budgetOptions: leadFormSettings.budgetOptions,
      projectTypes: leadFormSettings.projectTypes,
      emailRequired: leadFormSettings.emailRequired,
    })
    .from(leadFormSettings)
    .where(eq(leadFormSettings.siteId, siteId));
  const services = settings?.serviceCategoryIds.length
    ? await db
        .select({ value: serviceCategories.slug, label: serviceCategories.name })
        .from(contentSiteMappings)
        .innerJoin(serviceCategories, eq(serviceCategories.id, contentSiteMappings.entityId))
        .where(
          and(
            eq(contentSiteMappings.siteId, siteId),
            eq(contentSiteMappings.entityType, 'SERVICE_CATEGORY'),
            eq(serviceCategories.status, 'published'),
            inArray(serviceCategories.id, settings.serviceCategoryIds),
          ),
        )
        .orderBy(
          asc(contentSiteMappings.displayOrder),
          asc(serviceCategories.position),
          asc(serviceCategories.name),
        )
    : [];

  return {
    serviceOptions: [...services, NOT_SURE_OPTION],
    budgetOptions: [...(settings?.budgetOptions ?? []), NOT_SURE_OPTION.label],
    // [] = no project type on this website's form
    projectTypes: settings?.projectTypes ?? [],
    emailRequired: settings?.emailRequired ?? true,
  };
}
