import { Hono } from 'hono';
import { validate } from '../../lib/validate';
import { requireRole } from '../../middlewares/rbac';
import { COUNTRIES, searchPlaces } from '../../services/careerPlaces.service';
import { placesQuery } from '../../validators/career.validator';
import type { AppEnv } from '../../types';

// The choices of the job editor's location picker: HR and super admins
const r = new Hono<AppEnv>();
r.use('*', requireRole('HR'));

// GET /admin/careers/places?q=aus — up to 12 cities, [{ city, region, country, label }]
r.get('/', validate('query', placesQuery), (c) =>
  c.json({ success: true, data: searchPlaces(c.req.valid('query').q ?? '') }),
);

// GET /admin/careers/places/countries — every country, [{ code, name }]
r.get('/countries', (c) => c.json({ success: true, data: COUNTRIES }));

export default r;
