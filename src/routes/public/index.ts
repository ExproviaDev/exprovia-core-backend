import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { bodyLimit } from 'hono/body-limit';
import { AppError } from '../../lib/errors';
import { siteAuth } from '../../middlewares/siteAuth';
import { SiteRegistry } from '../../services/siteRegistry.service';
import type { AppEnv } from '../../types';
import bootstrapRoute from './bootstrap.route';
import servicesRoute from './services.route';
import servicePagesRoute from './servicePages.route';
import serviceCategoriesRoute from './serviceCategories.route';
import caseStudiesRoute from './caseStudies.route';
import leadsRoute from './leads.route';
import insightsRoute, { homeInsightsRoute, insightCategoriesRoute } from './insights.route';
import solutionGroupsRoute from './solutionGroups.route';
import solutionPagesRoute from './solutionPages.route';
import solutionsRoute from './solutions.route';
import workRoute from './work.route';
import reviewsRoute from './reviews.route';
import careersRoute from './careers.route';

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

const smallBody = bodyLimit({
  maxSize: 100 * 1024,
  onError: () => {
    throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
  },
});
// every body is small, except a careers application with its CV: that route sets its own 6 MB limit
pub.use('*', (c, next) =>
  c.req.method === 'POST' && c.req.path.endsWith('/careers/applications') ? next() : smallBody(c, next),
);

// 3) every public route needs x-site-key
pub.use('*', siteAuth);

pub.route('/', bootstrapRoute);
pub.route('/services', servicesRoute);
pub.route('/service-pages', servicePagesRoute);
pub.route('/service-categories', serviceCategoriesRoute);
pub.route('/case-studies', caseStudiesRoute);
pub.route('/solution-groups', solutionGroupsRoute);
pub.route('/solution-pages', solutionPagesRoute);
pub.route('/solutions', solutionsRoute);
pub.route('/leads', leadsRoute);
pub.route('/insights', insightsRoute);
pub.route('/insight-categories', insightCategoriesRoute);
pub.route('/home-insights', homeInsightsRoute);
pub.route('/work', workRoute);
pub.route('/reviews', reviewsRoute);
pub.route('/careers', careersRoute);

export default pub;
