import { asc, eq } from 'drizzle-orm';
import { db } from '../config/db';
import {
  serviceCategories,
  serviceCategoryBenefits,
  serviceCategoryFit,
  serviceCategoryIntro,
  serviceCategorySteps,
} from '../db/schema';

/*
 * A main service's Overview on its category page: a title, an accent and four lists, each list its own table
 * (position order). The editor gets it as it is stored; the website gets it as `details`, its contract
 * (exprovia-web-frontend src/schemas/serviceCategory.schema.ts, serviceCategoryDetailsSchema).
 */

export type Overview = {
  title: string | null;
  accent: string | null;
  intro: string[];
  fit: string[];
  benefits: { title: string; text: string }[];
  steps: { title: string; text: string }[];
};

/** The Overview of one main service, as stored (null when there is no such main service) */
export async function loadOverview(categoryId: string): Promise<Overview | null> {
  const [[head], intro, fit, benefits, steps] = await Promise.all([
    db
      .select({ title: serviceCategories.overviewTitle, accent: serviceCategories.overviewAccent })
      .from(serviceCategories)
      .where(eq(serviceCategories.id, categoryId)),
    db
      .select({ text: serviceCategoryIntro.text })
      .from(serviceCategoryIntro)
      .where(eq(serviceCategoryIntro.categoryId, categoryId))
      .orderBy(asc(serviceCategoryIntro.position)),
    db
      .select({ text: serviceCategoryFit.text })
      .from(serviceCategoryFit)
      .where(eq(serviceCategoryFit.categoryId, categoryId))
      .orderBy(asc(serviceCategoryFit.position)),
    db
      .select({ title: serviceCategoryBenefits.title, text: serviceCategoryBenefits.text })
      .from(serviceCategoryBenefits)
      .where(eq(serviceCategoryBenefits.categoryId, categoryId))
      .orderBy(asc(serviceCategoryBenefits.position)),
    db
      .select({ title: serviceCategorySteps.title, text: serviceCategorySteps.text })
      .from(serviceCategorySteps)
      .where(eq(serviceCategorySteps.categoryId, categoryId))
      .orderBy(asc(serviceCategorySteps.position)),
  ]);
  if (!head) return null;
  return {
    title: head.title,
    accent: head.accent,
    intro: intro.map((x) => x.text),
    fit: fit.map((x) => x.text),
    benefits,
    steps,
  };
}

/** The website's `details`: null without a title (the page then shows no Overview) */
export function overviewDetails(o: Overview | null) {
  if (!o?.title) return null;
  return {
    title: o.title,
    accent: o.accent,
    intro: o.intro,
    fit: o.fit,
    benefits: o.benefits,
    approach: o.steps,
  };
}
