import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { app } from '../src/app';
import { db } from '../src/config/db';
import { sites } from '../src/db/schema';
import { sha256 } from '../src/lib/crypto';
import { SiteRegistry } from '../src/services/siteRegistry.service';
import { KEY_MAIN, KEY_P1, adminReq, loginAs, publicGet } from './helpers';

// The contract from the API reference — strict(): an extra field fails too
const serviceItem = z
  .object({
    id: z.string().uuid(),
    slug: z.string(),
    title: z.string(),
    shortDescription: z.string(),
    iconName: z.string().nullable(),
    isFeatured: z.boolean(),
    displayOrder: z.number(),
  })
  .strict();

const serviceDetail = serviceItem
  .extend({
    cardPoints: z.array(z.string()),
    pagePublished: z.boolean(),
    metaTitle: z.string(),
    metaDescription: z.string(),
    locations: z.array(
      z.object({ fullSlug: z.string(), cityName: z.string(), countryCode: z.string() }).strict(),
    ),
  })
  .strict();

const bootstrap = z
  .object({
    site: z.object({ name: z.string(), slug: z.string() }).strict(),
    navigation: z.object({ megaMenu: z.array(z.unknown()) }).strict(),
    homepageSections: z.array(z.object({ sectionKey: z.string(), content: z.unknown() }).strict()),
  })
  .strict();

const body = async (path: string, key?: string) => (await publicGet(path, key)).json();

describe('site key', () => {
  it('401 without key', async () => {
    const res = await publicGet('/services');
    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe('MISSING_SITE_KEY');
  });

  it('403 with wrong key', async () => {
    expect((await publicGet('/services', 'exp_live_wrong')).status).toBe(403);
  });

  it('403 from a foreign browser origin, 200 from its own', async () => {
    expect((await publicGet('/services', KEY_MAIN, { origin: 'https://evil.example' })).status).toBe(403);
    // a known origin, but of another site
    expect((await publicGet('/services', KEY_MAIN, { origin: 'http://localhost:3002' })).status).toBe(403);
    expect((await publicGet('/services', KEY_MAIN, { origin: 'http://localhost:3000' })).status).toBe(200);
  });

  it('preflight: 204 and allowed for a known origin, not allowed for a stranger', async () => {
    const preflight = (origin: string) =>
      app.request('/api/v1/public/services', {
        method: 'OPTIONS',
        headers: {
          origin,
          'access-control-request-method': 'GET',
          'access-control-request-headers': 'x-site-key',
        },
      });
    const ok = await preflight('http://localhost:3000');
    expect(ok.status).toBe(204);
    expect(ok.headers.get('access-control-allow-origin')).toBe('http://localhost:3000');
    expect(ok.headers.get('access-control-allow-headers')).toContain('x-site-key');
    const evil = await preflight('https://evil.example');
    expect(evil.headers.get('access-control-allow-origin')).toBeNull();
  });

  describe('a turned-off site or a rotated key', () => {
    const KEY = 'exp_test_qa-isolation-key';
    let admin: string;
    let siteId: string;

    beforeAll(async () => {
      admin = await loginAs('admin@exprovia.test');
      const [row] = await db
        .insert(sites)
        .values({
          name: 'QA isolation',
          slug: 'qa-isolation',
          apiKeyHash: sha256(KEY),
          apiKeyPrefix: KEY.slice(0, 14),
        })
        .returning({ id: sites.id });
      siteId = row!.id;
      SiteRegistry.invalidate();
    });
    afterAll(async () => {
      await db.delete(sites).where(eq(sites.id, siteId));
      SiteRegistry.invalidate();
    });

    it('403 right after the site is turned off', async () => {
      expect((await publicGet('/bootstrap', KEY)).status).toBe(200);
      await adminReq(admin, 'PATCH', `/sites/${siteId}`, { isActive: false });
      expect((await publicGet('/bootstrap', KEY)).status).toBe(403);
      await adminReq(admin, 'PATCH', `/sites/${siteId}`, { isActive: true });
      expect((await publicGet('/bootstrap', KEY)).status).toBe(200);
    });

    it('the old key is refused right after a rotate; the new one works', async () => {
      const res = await adminReq(admin, 'POST', `/sites/${siteId}/rotate-key`);
      const { apiKey } = (await res.json()).data;
      expect((await publicGet('/bootstrap', KEY)).status).toBe(403);
      expect((await publicGet('/bootstrap', apiKey)).status).toBe(200);
    });
  });
});

describe('contracts', () => {
  it('bootstrap', async () => {
    const res = await body('/bootstrap', KEY_MAIN);
    expect(res.success).toBe(true);
    expect(bootstrap.safeParse(res.data).success).toBe(true);
    expect(res.data.site).toEqual({ name: 'Exprovia Global', slug: 'exprovia-main' });
    expect(res.data.navigation.megaMenu[0].title).toBe('Services');
    expect(res.data.homepageSections[0].sectionKey).toBe('hero');
  });

  it('services list, in display order', async () => {
    const res = await body('/services', KEY_MAIN);
    expect(z.array(serviceItem).safeParse(res.data).success).toBe(true);
    expect(res.data).toHaveLength(3);
    const orders = res.data.map((s: { displayOrder: number }) => s.displayOrder);
    expect(orders).toEqual([...orders].sort((a, b) => a - b));
  });

  it('service detail with the city pages this site shows', async () => {
    const res = await body('/services/cloud-architecture', KEY_MAIN);
    const parsed = serviceDetail.safeParse(res.data);
    expect(parsed.error?.issues ?? []).toEqual([]);
    expect(res.data.locations.map((l: { fullSlug: string }) => l.fullSlug).sort()).toEqual([
      'cloud-architecture-london',
      'cloud-architecture-new-york',
    ]);
  });

  it('unknown or badly formed slug → 404 / 400', async () => {
    expect((await publicGet('/services/no-such-service', KEY_MAIN)).status).toBe(404);
    expect((await publicGet('/services/Bad%20Slug', KEY_MAIN)).status).toBe(400);
  });
});

describe('tenant isolation', () => {
  it('portfolio-1 sees only its own services', async () => {
    const res = await body('/services', KEY_P1);
    expect(res.data.map((s: { slug: string }) => s.slug)).toEqual(['custom-software']);
  });

  it('portfolio-1 cannot open a service mapped only to main', async () => {
    expect((await publicGet('/services/cloud-architecture', KEY_P1)).status).toBe(403);
  });

  it('a shared service lists only the city pages mapped to that site', async () => {
    const res = await body('/services/custom-software', KEY_P1);
    expect(res.data.locations).toEqual([]);
  });

  it('portfolio-1 bootstrap has its own name and no main-site sections', async () => {
    const res = await body('/bootstrap', KEY_P1);
    expect(res.data.site).toEqual({ name: 'Portfolio One', slug: 'portfolio-1' });
    // the Solutions columns come from the solution tables (seeded on every site), nothing else
    expect(res.data.navigation.megaMenu.filter((col: { menu?: string }) => col.menu !== 'solutions')).toEqual(
      [],
    );
    expect(res.data.homepageSections).toEqual([]);
  });
});

describe('cache', () => {
  it('an admin edit shows on the public API at once', async () => {
    const writer = await loginAs('writer@exprovia.test');
    const before = await body('/services', KEY_MAIN); // now cached
    const ai = before.data.find((s: { slug: string }) => s.slug === 'ai-automation');
    await adminReq(writer, 'PATCH', `/services/${ai.id}`, { title: 'AI Automation (edited)' });
    const after = await body('/services', KEY_MAIN);
    expect(after.data.find((s: { slug: string }) => s.slug === 'ai-automation').title).toBe(
      'AI Automation (edited)',
    );
    await adminReq(writer, 'PATCH', `/services/${ai.id}`, { title: ai.title });
    expect((await body('/services/ai-automation', KEY_MAIN)).data.title).toBe(ai.title);
  });
});

const caseStudyItem = z
  .object({
    id: z.string().uuid(),
    slug: z.string(),
    clientName: z.string(),
    title: z.string(),
    summary: z.string(),
    metrics: z.array(z.object({ label: z.string(), value: z.string() }).strict()),
  })
  .strict();

const caseStudyDetail = caseStudyItem
  .extend({
    fullContentHtml: z.string(),
    coverImage: z.string().nullable(),
    seoMetadata: z.object({ metaTitle: z.string(), metaDescription: z.string() }).passthrough().nullable(),
  })
  .strict();

const locationItem = z
  .object({
    fullSlug: z.string(),
    cityName: z.string(),
    countryCode: z.string(),
    serviceSlug: z.string(),
    updatedAt: z.string().datetime(),
  })
  .strict();

const locationDetail = z
  .object({
    fullSlug: z.string(),
    cityName: z.string(),
    countryCode: z.string(),
    localizedTitle: z.string(),
    localizedContentHtml: z.string(),
    seoMetadata: z.object({ metaTitle: z.string(), metaDescription: z.string() }).passthrough(),
    schemaJson: z.record(z.string(), z.unknown()),
  })
  .strict();

const issues = (schema: z.ZodType, data: unknown) => schema.safeParse(data).error?.issues ?? [];

describe('contracts: locations and case studies', () => {
  it('locations list (slugs for static params and the sitemap)', async () => {
    const res = await body('/locations', KEY_MAIN);
    expect(issues(z.array(locationItem), res.data)).toEqual([]);
    expect(res.data).toHaveLength(6);
  });

  it('location detail, with SEO built from the service when it has none', async () => {
    const res = await body('/locations/cloud-architecture-new-york', KEY_MAIN);
    expect(issues(locationDetail, res.data)).toEqual([]);
    expect(res.data.seoMetadata.metaTitle).toBe(
      'Cloud Architecture & DevOps Services in New York | Exprovia',
    );
    expect(res.data.schemaJson).toMatchObject({ '@type': 'Service', areaServed: 'New York' });
  });

  it('case studies list and detail', async () => {
    const list = await body('/case-studies', KEY_MAIN);
    expect(issues(z.array(caseStudyItem), list.data)).toEqual([]);
    expect(list.data).toHaveLength(2);
    const detail = await body('/case-studies/fintech-migration', KEY_MAIN);
    expect(issues(caseStudyDetail, detail.data)).toEqual([]);
    expect(detail.data.metrics).toEqual([{ label: 'Latency Reduction', value: '45ms' }]);
  });

  it('unknown slug → 404', async () => {
    expect((await publicGet('/locations/nowhere-city', KEY_MAIN)).status).toBe(404);
    expect((await publicGet('/case-studies/no-such-case', KEY_MAIN)).status).toBe(404);
  });
});

describe('tenant isolation: locations and case studies', () => {
  it('portfolio-1 cannot open a location mapped only to main', async () => {
    expect((await publicGet('/locations/cloud-architecture-new-york', KEY_P1)).status).toBe(404);
  });

  it('portfolio-1 lists no city pages', async () => {
    expect((await body('/locations', KEY_P1)).data).toEqual([]);
  });

  it('portfolio-1 sees only its one case study, and cannot open the other', async () => {
    const res = await body('/case-studies', KEY_P1);
    expect(res.data).toHaveLength(1);
    const other = res.data[0].slug === 'fintech-migration' ? 'retail-platform' : 'fintech-migration';
    expect((await publicGet(`/case-studies/${res.data[0].slug}`, KEY_P1)).status).toBe(200);
    expect((await publicGet(`/case-studies/${other}`, KEY_P1)).status).toBe(404);
  });

  it('a site with no mappings gets empty lists, not someone else’s', async () => {
    const KEY_P2 = 'exp_dev_portfolio-2';
    for (const path of ['/services', '/locations', '/case-studies'])
      expect((await body(path, KEY_P2)).data).toEqual([]);
  });
});

describe('cache: detach', () => {
  it('detaching a case study removes it from that site at once', async () => {
    const writer = await loginAs('writer@exprovia.test');
    const [site] = await db.select({ id: sites.id }).from(sites).where(eq(sites.slug, 'portfolio-1'));
    const before = await body('/case-studies', KEY_P1); // now cached
    const list = await (
      await adminReq(writer, 'GET', `/mappings?siteId=${site!.id}&entityType=CASE_STUDY`)
    ).json();
    const mapping = list.data[0];
    await adminReq(writer, 'DELETE', `/mappings/${mapping.id}`);
    expect((await body('/case-studies', KEY_P1)).data).toEqual([]);
    expect((await publicGet(`/case-studies/${before.data[0].slug}`, KEY_P1)).status).toBe(404);
    // put it back
    await adminReq(writer, 'POST', '/mappings', {
      siteId: site!.id,
      entityType: 'CASE_STUDY',
      entityId: mapping.entityId,
      displayOrder: mapping.displayOrder,
    });
    expect((await body('/case-studies', KEY_P1)).data).toHaveLength(1);
  });
});

describe('solutions: ids in request bodies', () => {
  const missing = '00000000-0000-4000-8000-000000000000';
  let writer: string;
  let solutionId: string;

  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
    const list = await (await adminReq(writer, 'GET', '/solutions?limit=1')).json();
    solutionId = list.data[0].id;
  });

  it('an unknown groupId, serviceId or solutionId → 400, nothing saved', async () => {
    const create = await adminReq(writer, 'POST', '/solutions', {
      slug: 'orphan',
      groupId: missing,
      name: 'Orphan',
      summary: 'S',
      heroHeading: 'H',
      heroIntro: 'I',
      ctaHeading: 'C',
      ctaText: 'T',
    });
    expect(create.status).toBe(400);
    expect((await adminReq(writer, 'PATCH', `/solutions/${solutionId}`, { groupId: missing })).status).toBe(
      400,
    );
    expect(
      (await adminReq(writer, 'PUT', `/solutions/${solutionId}/services`, { serviceIds: [missing] })).status,
    ).toBe(400);
    expect(
      (await adminReq(writer, 'PUT', `/solutions/${solutionId}/related`, { solutionIds: [missing] })).status,
    ).toBe(400);
    expect(
      (await adminReq(writer, 'PUT', `/solutions/${solutionId}/sites`, { siteIds: [missing] })).status,
    ).toBe(400);
  });

  it('Mappings: an unknown solution or group id → 400', async () => {
    const [site] = await db.select({ id: sites.id }).from(sites).where(eq(sites.slug, 'portfolio-1'));
    for (const entityType of ['SOLUTION', 'SOLUTION_GROUP'])
      expect(
        (await adminReq(writer, 'POST', '/mappings', { siteId: site!.id, entityType, entityId: missing }))
          .status,
      ).toBe(400);
  });

  it('a solution taken off portfolio-1 is 404 there, still 200 on main', async () => {
    const list = await (await adminReq(writer, 'GET', `/solutions/${solutionId}/sites`)).json();
    const [p1] = await db.select({ id: sites.id }).from(sites).where(eq(sites.slug, 'portfolio-1'));
    const { slug } = (await (await adminReq(writer, 'GET', `/solutions/${solutionId}`)).json()).data;
    await adminReq(writer, 'PUT', `/solutions/${solutionId}/sites`, {
      siteIds: list.data.siteIds.filter((id: string) => id !== p1!.id),
    });
    try {
      expect((await publicGet(`/solution-pages/${slug}`, KEY_P1)).status).toBe(404);
      expect((await publicGet(`/solution-pages/${slug}`, KEY_MAIN)).status).toBe(200);
      expect((await publicGet(`/solutions/${slug}`, KEY_P1)).status).toBe(404);
      expect((await publicGet(`/solutions/${slug}`, KEY_MAIN)).status).toBe(200);
      const onP1 = (await (await publicGet('/solutions', KEY_P1)).json()).data as {
        solutions: { slug: string }[];
      }[];
      expect(onP1.flatMap((g) => g.solutions.map((x) => x.slug))).not.toContain(slug);
    } finally {
      await adminReq(writer, 'PUT', `/solutions/${solutionId}/sites`, { siteIds: list.data.siteIds });
    }
  });
});

describe('insights: ids in request bodies', () => {
  const missing = '00000000-0000-4000-8000-000000000000';
  let writer: string;
  let articleId: string;
  beforeAll(async () => {
    writer = await loginAs('writer@exprovia.test');
    const list = await (await adminReq(writer, 'GET', '/insights?limit=1')).json();
    articleId = list.data[0].id;
  });
  it('rejects missing category, related article and website ids', async () => {
    expect(
      (
        await adminReq(writer, 'POST', '/insights', {
          title: 'Missing',
          slug: 'missing-related-test',
          excerpt: 'Test',
          categoryId: missing,
        })
      ).status,
    ).toBe(400);
    expect((await adminReq(writer, 'PATCH', `/insights/${articleId}`, { categoryId: missing })).status).toBe(
      400,
    );
    expect(
      (await adminReq(writer, 'PUT', `/insights/${articleId}/related`, { insightIds: [missing] })).status,
    ).toBe(400);
    expect(
      (await adminReq(writer, 'PUT', `/insights/${articleId}/sites`, { siteIds: [missing] })).status,
    ).toBe(400);
  });
});
