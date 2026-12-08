import { Hono } from 'hono';
import { and, asc, eq } from 'drizzle-orm';
import { db } from '../../config/db';
import { siteSections } from '../../db/schema';
import { cached, siteCacheKey } from '../../services/cache.service';
import { solutionMenuColumns } from '../../services/solutionPage.service';
import type { AppEnv } from '../../types';

const TTL = 300; // seconds — a content change clears it earlier (Revalidation)

const r = new Hono<AppEnv>();

// GET /public/bootstrap — contract 7.A: site name, mega menu, homepage sections
r.get('/bootstrap', async (c) => {
  const site = c.get('site');
  const data = await cached(siteCacheKey(site.id, 'bootstrap'), TTL, async () => {
    const [rows, solutionColumns] = await Promise.all([
      db
        .select({
          sectionType: siteSections.sectionType,
          sectionKey: siteSections.sectionKey,
          content: siteSections.content,
        })
        .from(siteSections)
        .where(and(eq(siteSections.siteId, site.id), eq(siteSections.isActive, true)))
        .orderBy(asc(siteSections.displayOrder), asc(siteSections.sectionKey)),
      solutionMenuColumns(site.id),
    ]);
    const megaMenu = rows.find((s) => s.sectionType === 'NAVIGATION' && s.sectionKey === 'megaMenu');
    return {
      site: { name: site.name, slug: site.slug },
      // The Solutions columns come from the solution tables, never from the saved menu
      navigation: {
        megaMenu: [
          ...((megaMenu?.content as unknown[] | undefined) ?? []).filter(
            (col) => (col as { menu?: unknown } | null)?.menu !== 'solutions',
          ),
          ...solutionColumns,
        ],
      },
      homepageSections: rows
        .filter((s) => s.sectionType === 'HOMEPAGE')
        .map((s) => ({ sectionKey: s.sectionKey, content: s.content })),
    };
  });
  return c.json({ success: true, data });
});

export default r;
