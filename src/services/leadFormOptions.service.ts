import { and, asc, eq } from 'drizzle-orm';
import { db } from '../config/db';
import { contentSiteMappings, leadFormSettings, serviceCategories } from '../db/schema';

export const NOT_SURE_OPTION = { value: 'not-sure-yet', label: 'Not sure yet' } as const;

export async function getLeadFormOptions(siteId: string) {
  const [services, [settings]] = await Promise.all([
    db
      .select({ value: serviceCategories.slug, label: serviceCategories.name })
      .from(contentSiteMappings)
      .innerJoin(serviceCategories, eq(serviceCategories.id, contentSiteMappings.entityId))
      .where(
        and(
          eq(contentSiteMappings.siteId, siteId),
          eq(contentSiteMappings.entityType, 'SERVICE_CATEGORY'),
          eq(serviceCategories.status, 'published'),
          eq(serviceCategories.leadFormEnabled, true),
        ),
      )
      .orderBy(
        asc(contentSiteMappings.displayOrder),
        asc(serviceCategories.position),
        asc(serviceCategories.name),
      ),
    db
      .select({ budgetOptions: leadFormSettings.budgetOptions })
      .from(leadFormSettings)
      .where(eq(leadFormSettings.siteId, siteId)),
  ]);

  return {
    serviceOptions: [...services, NOT_SURE_OPTION],
    budgetOptions: [...(settings?.budgetOptions ?? []), NOT_SURE_OPTION.label],
  };
}
