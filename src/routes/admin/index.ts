import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { bodyLimit } from 'hono/body-limit';
import { env } from '../../config/env';
import { AppError } from '../../lib/errors';
import { adminAuth } from '../../middlewares/adminAuth';
import type { AppEnv } from '../../types';
import authRoute from './auth.route';
import sitesRoute from './sites.route';
import usersRoute from './users.route';
import servicesRoute from './services.route';
import serviceCategoriesRoute from './serviceCategories.route';
import locationsRoute from './locations.route';
import caseStudiesRoute from './caseStudies.route';
import siteOptionsRoute from './siteOptions.route';
import revalidationRoute from './revalidation.route';
import mappingsRoute from './mappings.route';
import leadsRoute from './leads.route';
import emailRoute from './email.route';
import solutionGroupsRoute from './solutionGroups.route';
import solutionsRoute from './solutions.route';
import solutionDefaultProcessRoute from './solutionDefaultProcess.route';
import insightsRoute from './insights.route';
import { insightCategoriesAdmin } from './insightTaxonomy.route';
import workCategoriesRoute from './workCategories.route';
import workRoute from './work.route';

const admin = new Hono<AppEnv>();

// শুধু dashboard-এর origin (ADMIN_CORS_ORIGIN) — cookie পাঠাতে credentials: true
admin.use(
  '*',
  cors({
    origin: env.adminOrigins,
    credentials: true,
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
    maxAge: 600,
  }),
);
admin.use(
  '*',
  bodyLimit({
    maxSize: 10 * 1024 * 1024, // bulk location import-এর জন্য বড়
    onError: () => {
      throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
    },
  }),
);

// login খোলা, বাকি সব login লাগবে
// ⚠️ /auth অবশ্যই secured-এর আগে: secured '/'-এ mount হয়, তাই ওর adminAuth সব path-এ বসে।
//    আগে register করা /auth handler response দিয়ে দেয়, তাই login-এ adminAuth পৌঁছায় না।
admin.route('/auth', authRoute);

const secured = new Hono<AppEnv>();
secured.use('*', adminAuth);
secured.route('/sites', sitesRoute);
secured.route('/users', usersRoute);
secured.route('/services', servicesRoute);
secured.route('/service-categories', serviceCategoriesRoute);
secured.route('/locations', locationsRoute);
secured.route('/case-studies', caseStudiesRoute);
secured.route('/site-options', siteOptionsRoute);
secured.route('/revalidation', revalidationRoute);
secured.route('/solution-groups', solutionGroupsRoute);
secured.route('/solutions', solutionsRoute);
secured.route('/solution-default-process', solutionDefaultProcessRoute);
secured.route('/insights', insightsRoute);
secured.route('/insight-categories', insightCategoriesAdmin);
secured.route('/work-categories', workCategoriesRoute);
secured.route('/work', workRoute);
secured.route('/mappings', mappingsRoute);
secured.route('/leads', leadsRoute);
secured.route('/email', emailRoute);

admin.route('/', secured);
export default admin;
