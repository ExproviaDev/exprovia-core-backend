import { Hono } from 'hono';
import { cached, siteCacheKey } from '../../services/cache.service';
import { solutionMenuColumns } from '../../services/solutionPage.service';
import type { AppEnv } from '../../types';

const TTL = 300; // seconds — a content change clears it earlier (Revalidation)

const r = new Hono<AppEnv>();

// GET /public/bootstrap — the site name and the Solutions columns of the mega menu
r.get('/bootstrap', async (c) => {
  const site = c.get('site');
  const data = await cached(siteCacheKey(site.id, 'bootstrap'), TTL, async () => ({
    site: { name: site.name, slug: site.slug },
    // the Solutions columns come from the solution tables
    navigation: { megaMenu: await solutionMenuColumns(site.id) },
  }));
  return c.json({ success: true, data });
});

export default r;
