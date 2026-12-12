import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { and, asc, eq } from 'drizzle-orm';
import { db } from '../src/config/db';
import { caseStudies, caseStudyMetrics, contentSiteMappings, services, sites } from '../src/db/schema';
import { Revalidation } from '../src/services/revalidation.service';
import { KEY_MAIN, KEY_P1, adminReq, categoryId, loginAs, publicGet } from './helpers';

// The case study panel of a service page can show one case study: what the admin left empty comes
// from it. The JSON shape stays the website's `proof`, so the website needs no change.
const SLUG = 'qa-proof';
const page = async (key: string) => (await (await publicGet(`/service-pages/${SLUG}`, key)).json()).data;

describe('service case study panel', () => {
  let writer: string;
  let id: string;
  let cs: { id: string; slug: string; headline: string; summary: string };
  let points: string[];
  let p1Id: string;
  let p1Mapping: (typeof contentSiteMappings.$inferSelect)[] = [];

  const patch = (body: unknown) => adminReq(writer, 'PATCH', `/services/${id}`, body);
  const ok = async (res: Response | Promise<Response>) => {
    const r = await res;
    expect(r.status, await r.clone().text()).toBeLessThan(300);
    return r;
  };

  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
    const admin = await loginAs('admin@exprovia.test');
    const [found] = await db
      .select({
        id: caseStudies.id,
        slug: caseStudies.slug,
        headline: caseStudies.headline,
        summary: caseStudies.summary,
      })
      .from(caseStudies)
      .where(eq(caseStudies.slug, 'velora'));
    cs = found!;
    const metrics = await db
      .select()
      .from(caseStudyMetrics)
      .where(eq(caseStudyMetrics.caseStudyId, cs.id))
      .orderBy(asc(caseStudyMetrics.position))
      .limit(3);
    points = metrics.map((m) => `${m.value} ${m.label}`);

    const created = await ok(
      adminReq(writer, 'POST', '/services', {
        slug: SLUG,
        title: 'QA Proof',
        shortDescription: 'Service for the case study panel tests.',
        categoryId: await categoryId('ai-agents'),
      }),
    );
    id = (await created.json()).data.id;
    await ok(adminReq(writer, 'PUT', `/services/${id}/sections/faq`, { heading: 'FAQ' }));
    await ok(adminReq(writer, 'PUT', `/services/${id}/faqs`, { items: [{ question: 'Q?', answer: 'A.' }] }));
    const siteRows = await db.select({ id: sites.id, slug: sites.slug }).from(sites);
    p1Id = siteRows.find((s) => s.slug === 'portfolio-1')!.id;
    for (const s of siteRows.filter((x) => x.slug === 'exprovia-main' || x.slug === 'portfolio-1'))
      await ok(adminReq(admin, 'POST', '/mappings', { siteId: s.id, entityType: 'SERVICE', entityId: id }));
    await ok(adminReq(writer, 'POST', `/services/${id}/publish`));
    await ok(adminReq(writer, 'POST', `/services/${id}/page/publish`));
  });

  afterAll(async () => {
    await db.delete(services).where(eq(services.id, id));
    await db.update(caseStudies).set({ status: 'published' }).where(eq(caseStudies.id, cs.id));
    if (p1Mapping.length) await db.insert(contentSiteMappings).values(p1Mapping).onConflictDoNothing();
  });

  it('a chosen case study fills the whole panel, in the website shape', async () => {
    expect((await page(KEY_MAIN)).proof).toBeUndefined();
    await ok(patch({ proofEnabled: true, proofCaseStudyId: cs.id }));
    expect((await page(KEY_MAIN)).proof).toEqual({
      eyebrow: 'Case study',
      heading: cs.headline,
      description: cs.summary,
      ...(points.length ? { points } : {}),
      link: { label: 'Read the case study', href: `/case-studies/${cs.slug}` },
    });
    const editor = await (await adminReq(writer, 'GET', `/services/${id}`)).json();
    expect(editor.data.proofCaseStudyId).toBe(cs.id);
    expect(editor.data.proofCaseStudy).toBeUndefined();
  });

  it('what the admin writes wins; empty parts still come from the case study', async () => {
    await ok(patch({ proofHeading: 'Support that scales', proofPoints: ['Own point'] }));
    const proof = (await page(KEY_MAIN)).proof;
    expect(proof).toMatchObject({
      heading: 'Support that scales',
      description: cs.summary,
      points: ['Own point'],
    });
    expect(proof.link.href).toBe(`/case-studies/${cs.slug}`);
    await ok(patch({ proofHeading: null, proofPoints: [] }));
  });

  it('hidden on a website that does not show the case study, and while it is a draft', async () => {
    p1Mapping = await db
      .delete(contentSiteMappings)
      .where(
        and(
          eq(contentSiteMappings.siteId, p1Id),
          eq(contentSiteMappings.entityType, 'CASE_STUDY'),
          eq(contentSiteMappings.entityId, cs.id),
        ),
      )
      .returning();
    expect((await page(KEY_P1)).proof).toBeUndefined();
    expect((await page(KEY_MAIN)).proof).toBeDefined();

    await db.update(caseStudies).set({ status: 'draft' }).where(eq(caseStudies.id, cs.id));
    await ok(patch({ proofEyebrow: 'Case study' })); // any save clears this site's page cache
    expect((await page(KEY_MAIN)).proof).toBeUndefined();
    await db.update(caseStudies).set({ status: 'published' }).where(eq(caseStudies.id, cs.id));
  });

  it('a case study change refreshes the service pages that show it', async () => {
    const target = await Revalidation.collect('CASE_STUDY', cs.id);
    expect(target.tags).toEqual(expect.arrayContaining([`case-study:${cs.slug}`, `service-page:${SLUG}`]));
  });

  it('an unknown case study → 409, not a uuid → 400; null removes it', async () => {
    expect((await patch({ proofCaseStudyId: '6f1c9a4e-2b7d-4c1a-9e3f-1a2b3c4d5e6f' })).status).toBe(409);
    expect((await patch({ proofCaseStudyId: 'velora' })).status).toBe(400);
    await ok(patch({ proofCaseStudyId: null, proofEyebrow: null }));
    expect((await page(KEY_MAIN)).proof).toBeUndefined(); // no heading, text or link of its own
  });
});
