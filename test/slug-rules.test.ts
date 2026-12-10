import { describe, it, expect } from 'vitest';
import { slugSchema } from '../src/validators/common.validator';
import { createCaseStudySchema } from '../src/validators/caseStudy.validator';
import { createInsightSchema } from '../src/validators/insight.validator';
import { createSolutionSchema } from '../src/validators/solution.validator';
import { createWorkSchema, workCategorySchema } from '../src/validators/work.validator';

// Admin forms must not accept a slug that the public detail routes (slugParam) then reject with a 400.
const adminSlugs = {
  'case study': createCaseStudySchema.shape.slug,
  insight: createInsightSchema.shape.slug,
  solution: createSolutionSchema.shape.slug,
  work: createWorkSchema.shape.slug,
  'work category': workCategorySchema.shape.slug,
};

describe('admin slugs open on the public site', () => {
  for (const [name, schema] of Object.entries(adminSlugs)) {
    it(`${name}: rejects what the public API rejects`, () => {
      for (const bad of ['a', 'a--b', 'case-', '-case', 'Case', '1case'])
        expect(schema.safeParse(bad).success, bad).toBe(false);
    });

    it(`${name}: what it accepts, the public API accepts`, () => {
      for (const good of ['ab', 'case-1', 'web-design-dhaka']) {
        expect(schema.safeParse(good).success, good).toBe(true);
        expect(slugSchema.safeParse(good).success, good).toBe(true);
      }
    });
  }
});
