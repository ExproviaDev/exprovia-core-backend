import { Hono } from 'hono';
import { cached, siteCacheKey } from '../../services/cache.service';
import { siteGroups } from '../../services/solutionPage.service';
import type { AppEnv } from '../../types';

const TTL = 300;
const r = new Hono<AppEnv>();

// GET /public/solution-groups — the groups this website shows (menu columns, /solutions sections)
r.get('/', async (c) => {
  const site = c.get('site');
  const data = await cached(siteCacheKey(site.id, 'solution-groups'), TTL, () => siteGroups(site.id));
  return c.json({ success: true, data });
});

export default r;
