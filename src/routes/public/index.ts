import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { bodyLimit } from 'hono/body-limit';
import { AppError } from '../../lib/errors';
import { siteAuth } from '../../middlewares/siteAuth';
import { SiteRegistry } from '../../services/siteRegistry.service';
import type { AppEnv } from '../../types';
import bootstrapRoute from './bootstrap.route';
import servicesRoute from './services.route';
// Day 5 (EXP-12): import locationsRoute from './locations.route';
// Day 5 (EXP-12): import caseStudiesRoute from './caseStudies.route';
// Day 6: import leadsRoute from './leads.route';

const pub = new Hono<AppEnv>();

// 1) the site list must be in memory (for the CORS origin check)
pub.use('*', async (_c, next) => {
  await SiteRegistry.ensure();
  await next();
});

// 2) Preflight: the union of every active site's origins. siteAuth does the real per-site check.
pub.use(
  '*',
  cors({
    origin: (origin) => (origin && SiteRegistry.isKnownOrigin(origin) ? origin : null),
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'x-site-key'],
    maxAge: 600,
  }),
);

pub.use(
  '*',
  bodyLimit({
    maxSize: 100 * 1024,
    onError: () => {
      throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
    },
  }),
);

// 3) every public route needs x-site-key
pub.use('*', siteAuth);

pub.route('/', bootstrapRoute);
pub.route('/services', servicesRoute);
// Day 5 (EXP-12): pub.route('/locations', locationsRoute);
// Day 5 (EXP-12): pub.route('/case-studies', caseStudiesRoute);
// Day 6: pub.route('/leads', leadsRoute);

export default pub;
