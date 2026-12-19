/**
 * The API description that /api/docs shows (Swagger UI).
 *
 * Request bodies and query strings come straight from the zod validators the routes use,
 * so they cannot drift from the code. test/api-docs.test.ts fails if a route is added
 * without a line here (or a line here has no route).
 */
import { z } from 'zod';
import type { UserRole } from '../db/schema';
import { paginationQuery } from '../lib/pagination';
import {
  adminJobListQuery,
  createJobSchema,
  departmentSchema,
  duplicateJobSchema,
  publicJobsQuery,
  questionsSchema,
  updateDepartmentSchema,
  updateJobSchema,
} from '../validators/career.validator';
import { revalidateBodySchema, revalidationLogsQuery } from '../routes/admin/revalidation.route';
import { categoryListQuery } from '../routes/public/serviceCategories.route';
import { solutionGroupsQuery } from '../routes/public/solutions.route';
import { userListQuery } from '../routes/admin/users.route';
import { workCardsQuery, workPublicListQuery } from '../routes/public/work.route';
import {
  createSiteSchema,
  createUserSchema,
  loginSchema,
  updateSiteSchema,
  updateUserSchema,
} from '../validators/admin.validator';
import {
  audienceSchema,
  createCampaignSchema,
  recipientListQuery,
  templateSchema,
  testEmailSchema,
} from '../validators/email.validator';
import {
  createLeadSchema,
  leadFormSettingsSchema,
  leadListQuery,
  updateLeadSchema,
} from '../validators/lead.validator';
import {
  createWorkSchema,
  updateWorkSchema,
  workCategorySchema,
  updateWorkCategorySchema,
  workListQuery,
  workSizeSchema,
  updateWorkSizeSchema,
  workTechnologySchema,
  updateWorkTechnologySchema,
  workIntegrationSchema,
  updateWorkIntegrationSchema,
} from '../validators/work.validator';
import {
  caseStudiesListQuery,
  createCaseStudySchema,
  heroFactsSchema,
  metricsSchema,
  patchCaseStudySchema,
  publicCaseStudiesQuery,
  roadmapSchema,
  slidesSchema,
} from '../validators/caseStudy.validator';
import {
  attachSchema,
  bulkAttachSchema,
  mappingListQuery,
  moveSchema,
  reorderSchema,
  updateMappingSchema,
} from '../validators/mapping.validator';
import {
  cardsSchema,
  chatScenariosSchema,
  createCategorySchema,
  createServiceSchema,
  extraSectionsSchema,
  factsSchema,
  categoryOverviewSchema,
  categoryPageQuery,
  categoryServicesQuery,
  faqsSchema,
  integrationsSchema,
  plansSchema,
  problemsSchema,
  processStepsSchema,
  reorderIdsSchema,
  sectionSchema,
  serviceListQuery,
  siteIdsSchema,
  stagesSchema,
  updateCategorySchema,
  updateServiceSchema,
} from '../validators/service.validator';
import {
  capabilitiesSchema,
  challengesSchema,
  createGroupSchema,
  createSolutionSchema,
  relatedSchema,
  solutionFaqsSchema,
  solutionListQuery,
  solutionSectionSchema,
  solutionServicesSchema,
  solutionStepsSchema,
  statsSchema,
  updateGroupSchema,
  updateSolutionSchema,
} from '../validators/solution.validator';
import {
  createReviewSchema,
  publicReviewsQuery,
  reviewListQuery,
  updateReviewSchema,
} from '../validators/review.validator';
import {
  createInsightCategorySchema,
  createInsightSchema,
  insightBlocksSchema,
  insightFaqsSchema,
  insightRelatedSchema,
  insightReorderSchema,
  insightsListQuery,
  patchInsightSchema,
  publicInsightsQuery,
  updateInsightCategorySchema,
} from '../validators/insight.validator';
import {
  consentSchema,
  formFieldsSchema,
  formSettingsSchema,
  pageSchema,
} from '../validators/careerPage.validator';
import {
  applicationEmailSchema,
  applicationListQuery,
  applicationNoteSchema,
  emailDraftQuery,
  emailTemplateSchema,
  updateApplicationSchema,
} from '../validators/careerApplication.validator';

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
/** site = x-site-key header · admin = dashboard login · none = open (email links, health) · webhook = Resend signature */
type Auth = 'site' | 'admin' | 'none' | 'webhook';
type Produces = 'json' | 'csv' | 'xlsx' | 'html' | 'file';

export type DocRoute = {
  method: Method;
  /** Hono style, e.g. /api/v1/admin/services/:id */
  path: string;
  tag: string;
  summary: string;
  description?: string;
  auth: Auth;
  /** who may call it, besides SUPER_ADMIN (who may call everything) */
  role?: Exclude<UserRole, 'SUPER_ADMIN'> | 'SUPER_ADMIN';
  body?: z.ZodType;
  query?: z.ZodType;
  /** success status, default 200 */
  ok?: 200 | 201 | 202;
  produces?: Produces;
};

const A = '/api/v1/admin';
const P = '/api/v1/public';
const E = '/api/v1/email';

const writer = { auth: 'admin', role: 'CONTENT_WRITER' } as const;
const leadsMgr = { auth: 'admin', role: 'LEAD_MANAGER' } as const;
const hr = { auth: 'admin', role: 'HR' } as const;
const superAdmin = { auth: 'admin', role: 'SUPER_ADMIN' } as const;
const site = { auth: 'site' } as const;

const LIST =
  'A page of rows, 20 unless ?limit= (at most 100): `{ success, data: [...], meta: { limit, total, nextCursor, prevCursor } }`. For the next or previous page send meta.nextCursor or meta.prevCursor back as ?cursor= with the same filters and sort (null: there is none). A cursor of another list or sort is 400 on cursor.';
const SITE_CONTENT =
  'Only published items that this website shows (Mappings in the dashboard), in the dashboard order. Cached for 5 minutes and cleared as soon as something changes in the dashboard.';

export const DOC_ROUTES: DocRoute[] = [
  // ───────── System ─────────
  { method: 'get', path: '/health', tag: 'System', summary: 'Is the API and its database up?', auth: 'none' },

  // ───────── Public: the websites ─────────
  {
    method: 'get',
    path: `${P}/bootstrap`,
    tag: 'Public: website',
    summary: 'Site name and the Solutions columns of the mega menu',
    description: 'Call it once per page load (server side). Cached per site.',
    ...site,
  },
  {
    method: 'get',
    path: `${P}/service-categories`,
    tag: 'Public: services',
    summary:
      'The main services this site shows, with their service cards (home cards, /services blocks, footer)',
    description: `Each main service: name, tagline, texts, tags, icon (Lucide name from react-icons/lu, e.g. LuShoppingCart), color (#RRGGBB), imageUrl, isFeatured, serviceCount, and its services. **Home page: call it with ?featured=true** (only the main services featured for this site in Mappings, at most 6). Order: this site's order (Mappings → Main services); the services of each, in Mappings → Services order. data is the list, meta: { nextCursor, hasMore }. Cursor pagination: 12 a page unless ?limit= (1-100), then the same query plus &cursor=<meta.nextCursor> until nextCursor is null. Each category carries only its first 4 services (serviceCount says how many it has; the rest: /service-categories/:slug/services). For every name and slug at once use /service-categories/menu. A bad limit or cursor is 400 VALIDATION_ERROR on that field. A card links to /services/<slug> when pagePublished is true, otherwise to the contact form. ${SITE_CONTENT}`,
    query: categoryListQuery,
    ...site,
  },
  {
    method: 'get',
    path: `${P}/service-categories/menu`,
    tag: 'Public: services',
    summary: 'Small index: every main service of this site (featured or not) with its sub-service names',
    description: `Small on purpose, for the mega menu, the service finder, the other categories and breadcrumbs: \`[{ name, slug, tagline, description, tags, icon, color, imageUrl, services: [{ name, slug, hasPage }] }]\` (no card texts). Link a sub-service to /services/<slug> when hasPage is true, otherwise to /services#<main service slug>. Tag the fetch \`service-categories\` so it refreshes when services change. ${SITE_CONTENT}`,
    ...site,
  },
  {
    method: 'get',
    path: `${P}/service-categories/:slug`,
    tag: 'Public: services',
    summary: 'One main service (its category page): fields, Overview (details) and its services',
    description:
      "The same fields as one item of /service-categories, with serviceCount, and details: the page's Overview { title, accent, intro: string[], fit: string[], benefits: [{ title, text }], approach: [{ title, text }] }, or null when it has none. services may be []. Only the first page of its services comes, 12 unless ?limit=, and meta.nextCursor is where /service-categories/:slug/services goes on. 404 NOT_FOUND: no such published main service. 403 NOT_ON_THIS_SITE: this website does not show it.",
    query: categoryPageQuery,
    ...site,
  },
  {
    method: 'get',
    path: `${P}/service-categories/:slug/services`,
    tag: 'Public: services',
    summary: "One page of a main service's services (12 unless ?limit=)",
    description:
      'The same cards and order as /service-categories/:slug. data: the cards, meta: { nextCursor, hasMore }; send meta.nextCursor back as ?cursor= with the same limit until it is null. A service added meanwhile never shifts or repeats a page. 400 on a bad limit or cursor; 404 / 403 as /service-categories/:slug.',
    query: categoryServicesQuery,
    ...site,
  },
  {
    method: 'get',
    path: `${P}/services`,
    tag: 'Public: services',
    summary: 'All services this site shows (flat list)',
    description: SITE_CONTENT,
    ...site,
  },
  {
    method: 'get',
    path: `${P}/services/:slug`,
    tag: 'Public: services',
    summary: 'One service (card level data)',
    description:
      '404 NOT_FOUND: no such published service. 403 NOT_ON_THIS_SITE: it exists, but this site does not show it (it or its main service is not mapped here).',
    ...site,
  },
  {
    method: 'get',
    path: `${P}/service-pages`,
    tag: 'Public: services',
    summary: 'Slugs of services that have their own page (for the sitemap and static paths)',
    description: SITE_CONTENT,
    ...site,
  },
  {
    method: 'get',
    path: `${P}/service-pages/:slug`,
    tag: 'Public: services',
    summary: 'One full service page: hero, sections, cards, FAQs, plans, chat scenarios, SEO',
    description:
      '404 NOT_FOUND: no such published page. 403 NOT_ON_THIS_SITE: it is published, but this site does not show the service. hero always has imageUrl, imageAlt, videoUrl, videoAlt and videoPoster: the media kind the editor chose is filled, the other is null (alt falls back to the hero heading). A picture also comes as hero.image { src, alt }. proof (the case study panel) keeps its shape: when the service has a case study (proofCaseStudyId), the empty parts come from it ("Case study", its headline, summary, first 3 metrics, a link to /case-studies/<slug>); it is left out when that case study is not live on this site.',
    ...site,
  },
  {
    method: 'get',
    path: `${P}/case-studies`,
    tag: 'Public: website',
    summary: 'Case studies this site shows: slug, client, headline, summary, demo, cover, metrics, featured',
    description:
      'Published case studies mapped to this site, in its Mappings order, then by client. featured comes from the mapping. data: the cards, meta: { nextCursor, hasMore }. Cursor pagination: 12 a page unless ?limit= (1-100), then the same query plus &cursor=<meta.nextCursor> until nextCursor is null (the sitemap: follow it to the end). A case study added meanwhile never shifts or repeats the next page. A bad limit or cursor is 400 VALIDATION_ERROR on that field. Tag the fetch `case-studies`.',
    query: publicCaseStudiesQuery,
    ...site,
  },
  {
    method: 'get',
    path: `${P}/case-studies/:slug`,
    tag: 'Public: website',
    summary: 'One whole case study page: the listing fields plus hero, showcase, phases',
    description:
      'The shape of exprovia-web-frontend src/schemas/caseStudyPage.schema.ts. phases → sections (id, navLabel, title, intro, aliases) → blocks of 17 types. Optional fields are null. showcase is null without a title or slides. hero.demoSectionId is the section marked as the demo. 404 NOT_FOUND when it does not exist, is a draft, or this site does not show it. Tag the fetch `case-study:<slug>`.',
    ...site,
  },
  {
    method: 'get',
    path: `${P}/solutions`,
    tag: 'Public: solutions',
    summary: 'The /solutions page: the groups this site shows, each with its pages (home: ?featured=true)',
    description: `Each group: id, anchor, label, title, intro, icon, iconUrl, tone, color (#RRGGBB), statLabel, badge, order, featured, and its solutions: [{ slug, name, tone, color, icon, iconUrl, imageUrl, summary, featured, updatedAt }]. icon is a Lucide name (react-icons/lu, e.g. LuFactory); iconUrl is the old Cloudinary SVG, draw it only while icon is null. **Home page: call it with ?featured=true** (only the groups ticked "On the home page" for this site in Mappings → Solution groups). A solution's featured is "Most requested". Order: this site's order (Mappings → Solution groups), then the order inside the group. A group with no page here is left out. tone (p, s, t) is for the .c-p / .c-s / .c-t classes; color is the exact colour. Tag the fetch \`solution-pages\`. ${SITE_CONTENT}`,
    query: solutionGroupsQuery,
    ...site,
  },
  {
    method: 'get',
    path: `${P}/solutions/menu`,
    tag: 'Public: solutions',
    summary: 'Mega menu: the Solutions columns of this site',
    description: `Small on purpose: \`[{ id, label, href, icon, iconUrl, tone, color, hasMore, solutions: [{ name, slug, href }] }]\`. At most 7 solutions a column; hasMore → show "View all" (href). Same groups and order as /solutions. Tag the fetch \`solution-pages\`. ${SITE_CONTENT}`,
    ...site,
  },
  {
    method: 'get',
    path: `${P}/solutions/:slug`,
    tag: 'Public: solutions',
    summary: 'One whole solution page (the details page)',
    description:
      'The same as /solution-pages/:slug: the shape of the website solutionPageSchema. 404 NOT_FOUND when the page does not exist, is a draft, or this site does not show it (never 403). Tag the fetch `solution-page:<slug>`.',
    ...site,
  },
  {
    method: 'get',
    path: `${P}/solution-groups`,
    tag: 'Public: solutions',
    summary: 'The solution groups this site shows (Solutions menu columns, /solutions sections)',
    description: `The website's solutionGroupSchema, with icon (a Lucide name from react-icons/lu, or null) and the old iconUrl (a Cloudinary SVG, used only while icon is null). order is this site's order (Mappings → Solution groups); anchor falls back to id. ${SITE_CONTENT}`,
    ...site,
  },
  {
    method: 'get',
    path: `${P}/solution-pages`,
    tag: 'Public: solutions',
    summary: 'The solution pages this site shows, listing fields only (cards, menu items, sitemap)',
    description: `[{ slug, name, group, tone, color, icon, iconUrl, summary, featured, updatedAt }]. featured is "Most requested" for this site (Mappings → Solutions). A page whose group is unpublished or not on this site is still listed: the website leaves it out of the menu and /solutions only. ${SITE_CONTENT}`,
    ...site,
  },
  {
    method: 'get',
    path: `${P}/solution-pages/:slug`,
    tag: 'Public: solutions',
    summary: 'One whole solution page, in the shape of the website solutionPageSchema',
    description:
      'serviceIds and related only list services and solutions this site shows. A section with no items is null. 404 NOT_FOUND when the page does not exist, is a draft, or this site does not show it (never 403).',
    ...site,
  },
  {
    method: 'get',
    path: `${P}/insights`,
    tag: 'Public: insights',
    summary:
      'The articles this site shows, newest first, a page at a time (cursor pagination; home: ?limit=6)',
    description: `data: [{ slug, title, excerpt, category, tone, color, cover: { src, alt }, publishedAt, updatedAt, readMinutes, author: { name, role, avatarUrl }, featured, published }], meta: { nextCursor, hasMore }. Pages: 12 unless ?limit= (1-100), then the same query plus &cursor=<meta.nextCursor> until nextCursor is null (the sitemap: follow it to the end). A new article never shifts or repeats the next page's cards. ?category=<id of /insight-categories> and ?featured=true filter the list. A bad cursor, category or featured is 400 VALIDATION_ERROR on that field. Dates are YYYY-MM-DD. author is this website (its name): there is no author table. featured is "Editor's pick" for this site (Mappings → Insights). readMinutes is worked out from the body when the admin leaves it empty. Tag the fetch \`insights\`. ${SITE_CONTENT}`,
    query: publicInsightsQuery,
    ...site,
  },
  {
    method: 'get',
    path: `${P}/insights/:slug`,
    tag: 'Public: insights',
    summary: 'One whole article: the listing fields plus seo, takeaways, body, faqs, related',
    description:
      'body is a list of typed blocks (heading with a unique id, paragraph, list, callout, quote, image, table { header, rows }, code). Running text may hold **bold** and [text](link) only. There is no cta: the website shows its own fixed box. related lists only slugs this site shows. 404 NOT_FOUND when it does not exist, is a draft, or this site does not show it (never 403). Tag the fetch `insight:<slug>`.',
    ...site,
  },
  {
    method: 'get',
    path: `${P}/insight-categories`,
    tag: 'Public: insights',
    summary:
      'The insight categories this site has a published article in, in order: [{ id, label, tag, tone, color, order }]',
    description:
      'For the filter on /insights: a category with no published article on this site is left out. Tag the fetch `insight-categories` (publishing, unpublishing or moving an article refreshes it).',
    ...site,
  },
  {
    method: 'get',
    path: `${P}/home-insights`,
    tag: 'Public: insights',
    summary: 'The home page articles: only the ones the admin chose, in order, at most 6',
    description:
      'The same cards as /insights, but only the articles switched "On the home page" in Mappings → Insights for this site, published, in the Mappings order. Fewer than 6 chosen → fewer cards (nothing is added); none → []. No query. Tag the fetch `home-insights`.',
    ...site,
  },
  {
    method: 'get',
    path: `${P}/leads/form-options`,
    tag: 'Public: contact form',
    summary: 'Service and budget choices for this website’s lead form',
    description:
      'Includes only the published main services selected for this website and always includes “Not sure yet”.',
    ...site,
  },
  {
    method: 'post',
    path: `${P}/leads`,
    tag: 'Public: contact form',
    summary: 'Send a contact form',
    description:
      'Stores the lead with its selected service, goal, budget, and source page, emails the team and sends it to the CRM. Service and budget values must match this site’s `/leads/form-options` response. `marketingConsent: true` only when the person ticked "send me offers". Keep `website` empty: it is a hidden bot trap. 5 per 10 minutes per site and IP. From a browser, the Origin must be one of the site’s allowed origins (a server-side fetch sends none).',
    body: createLeadSchema,
    ok: 201,
    ...site,
  },

  // ───────── Email links (no key: people open them from an email) ─────────
  {
    method: 'get',
    path: `${E}/unsubscribe/:token`,
    tag: 'Email links',
    summary: 'Unsubscribe page: asks “Stop these emails?”',
    description: 'Only shows a page; nothing changes until the button (the POST) is pressed.',
    auth: 'none',
    produces: 'html',
  },
  {
    method: 'post',
    path: `${E}/unsubscribe/:token`,
    tag: 'Email links',
    summary: 'Unsubscribe (the page’s button, and the one-click unsubscribe of Gmail and others)',
    auth: 'none',
    produces: 'html',
  },
  {
    method: 'post',
    path: `${E}/resend-webhook`,
    tag: 'Email links',
    summary: 'Resend tells us an email was delivered, bounced or marked as spam',
    description:
      'Called by Resend only, signed with RESEND_WEBHOOK_SECRET (svix-id, svix-timestamp, svix-signature headers). 503 when the secret is not set, 401 on a bad signature.',
    auth: 'webhook',
  },

  // ───────── Admin: login ─────────
  {
    method: 'post',
    path: `${A}/auth/login`,
    tag: 'Admin: login',
    summary: 'Log in; sets the session cookie',
    description:
      'Sets the httpOnly `exp_admin` cookie, which the dashboard (and “Try it out” here) sends on the next calls. Returns the user. 10 tries per 15 minutes per IP.',
    body: loginSchema,
    auth: 'none',
  },
  {
    method: 'post',
    path: `${A}/auth/logout`,
    tag: 'Admin: login',
    summary: 'Log out this device: clears the cookie and ends the token',
    description:
      'Ends only the session of the token sent here (this device): from then on that token gets 401, as the cookie or a Bearer header. The same user stays logged in on other devices. A new password or a disabled account (PATCH /admin/users/:id) ends all of that user’s sessions, except the one of an admin who changes their own password. Needs no valid token: without one it only clears the cookie. Always 200.',
    auth: 'none',
  },
  {
    method: 'get',
    path: `${A}/auth/me`,
    tag: 'Admin: login',
    summary: 'Who is logged in (id, email, name, role)',
    auth: 'admin',
  },

  // ───────── Admin: websites, users ─────────
  { method: 'get', path: `${A}/sites`, tag: 'Admin: websites', summary: 'All websites', ...superAdmin },
  { method: 'get', path: `${A}/sites/:id`, tag: 'Admin: websites', summary: 'One website', ...superAdmin },
  {
    method: 'post',
    path: `${A}/sites`,
    tag: 'Admin: websites',
    summary: 'Add a website',
    description: 'Returns its site key (`apiKey`) this once; it is not shown again.',
    body: createSiteSchema,
    ok: 201,
    ...superAdmin,
  },
  {
    method: 'patch',
    path: `${A}/sites/:id`,
    tag: 'Admin: websites',
    summary: 'Change a website',
    body: updateSiteSchema,
    ...superAdmin,
  },
  {
    method: 'post',
    path: `${A}/sites/:id/rotate-key`,
    tag: 'Admin: websites',
    summary: 'Make a new site key (returned once; the old one stops working at once)',
    ...superAdmin,
  },
  {
    method: 'post',
    path: `${A}/sites/:id/rotate-revalidation-secret`,
    tag: 'Admin: websites',
    summary: 'Make a new revalidation secret',
    ...superAdmin,
  },
  {
    method: 'get',
    path: `${A}/users`,
    tag: 'Admin: users',
    summary: 'Dashboard users',
    description: LIST,
    query: userListQuery,
    ...superAdmin,
  },
  {
    method: 'post',
    path: `${A}/users`,
    tag: 'Admin: users',
    summary: 'Add a user',
    body: createUserSchema,
    ok: 201,
    ...superAdmin,
  },
  {
    method: 'patch',
    path: `${A}/users/:id`,
    tag: 'Admin: users',
    summary: 'Change a user (role, name, active, password)',
    body: updateUserSchema,
    ...superAdmin,
  },
  { method: 'delete', path: `${A}/users/:id`, tag: 'Admin: users', summary: 'Delete a user', ...superAdmin },

  // ───────── Admin: main services (categories) ─────────
  {
    method: 'get',
    path: `${A}/service-categories`,
    tag: 'Admin: main services',
    summary: 'All main services in order, with how many services each has and their siteIds',
    description: 'siteIds: the websites that show it (Mappings → Main services).',
    ...writer,
  },
  {
    method: 'get',
    path: `${A}/service-categories/:id`,
    tag: 'Admin: main services',
    summary: 'One main service',
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/service-categories`,
    tag: 'Admin: main services',
    summary: 'Add a main service (goes to the end)',
    body: createCategorySchema,
    ok: 201,
    ...writer,
  },
  {
    method: 'patch',
    path: `${A}/service-categories/:id`,
    tag: 'Admin: main services',
    summary: 'Change a main service',
    body: updateCategorySchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/service-categories/reorder`,
    tag: 'Admin: main services',
    summary: 'New order of the main services (every id once)',
    body: reorderIdsSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/service-categories/:id/services/reorder`,
    tag: 'Admin: main services',
    summary: 'New order of the services inside one main service',
    body: reorderIdsSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/service-categories/:id/sites`,
    tag: 'Admin: main services',
    summary: 'The websites that show this main service (and its services)',
    description:
      'The whole list ([] = no website). Other websites hide it and its services, and get 403 NOT_ON_THIS_SITE for them. A new website gets it at the end of its list, not featured (feature it in Mappings). Its services keep their own site mappings.',
    body: siteIdsSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/service-categories/:id/overview`,
    tag: 'Admin: main services',
    summary: "Save the category page's Overview",
    description:
      'The whole Overview: title, accent, intro (paragraphs), fit (points), benefits and steps ([{ title, text }]). The lists replace the stored ones in the order sent; an empty Overview turns it off on the website. Anything without a title is 400 on title. GET /admin/service-categories/:id gives it back as overview.',
    body: categoryOverviewSchema,
    ...writer,
  },
  {
    method: 'delete',
    path: `${A}/service-categories/:id`,
    tag: 'Admin: main services',
    summary: 'Delete a main service',
    description: '409 CATEGORY_IN_USE while it still has services.',
    ...writer,
  },

  // ───────── Admin: services ─────────
  {
    method: 'get',
    path: `${A}/services`,
    tag: 'Admin: services',
    summary: 'Services list',
    description: LIST,
    query: serviceListQuery,
    ...writer,
  },
  {
    method: 'get',
    path: `${A}/services/:id`,
    tag: 'Admin: services',
    summary: 'One service with all its page parts',
    ...writer,
  },
  {
    method: 'get',
    path: `${A}/services/:id/sites`,
    tag: 'Admin: services',
    summary: 'The websites that show this service',
    description:
      '`{ siteIds, categorySiteIds }`. categorySiteIds: the websites of its main service; on any other website the service stays hidden.',
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/services/:id/sites`,
    tag: 'Admin: services',
    summary: 'Show this service only on these websites',
    description:
      'The whole list (the same rows as the Mappings page). [] = no website. A website that stays keeps its order; a new one gets it at the end.',
    body: siteIdsSchema,
    ...writer,
  },
  {
    method: 'get',
    path: `${A}/services/:id/preview`,
    tag: 'Admin: services',
    summary: 'The service page as the website would get it, even when not published',
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/services`,
    tag: 'Admin: services',
    summary: 'Add a service (as a draft)',
    body: createServiceSchema,
    ok: 201,
    ...writer,
  },
  {
    method: 'patch',
    path: `${A}/services/:id`,
    tag: 'Admin: services',
    summary: 'Change a service’s main fields',
    description:
      'proofCaseStudyId: the case study the case study panel shows (null = none). Its parts fill the proof fields left empty. 409 REFERENCE_ERROR: no such case study.',
    body: updateServiceSchema,
    ...writer,
  },
  {
    method: 'delete',
    path: `${A}/services/:id`,
    tag: 'Admin: services',
    summary: 'Delete a service',
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/services/:id/publish`,
    tag: 'Admin: services',
    summary: 'Show the service (its card) on the websites',
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/services/:id/unpublish`,
    tag: 'Admin: services',
    summary: 'Hide the service from the websites',
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/services/:id/page/publish`,
    tag: 'Admin: services',
    summary: 'Give the service its own page (/services/<slug>)',
    description: '422 PAGE_EMPTY until at least one section has a heading and an item.',
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/services/:id/page/unpublish`,
    tag: 'Admin: services',
    summary: 'Take the service page down (the card stays)',
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/services/:id/sections/:key`,
    tag: 'Admin: service page parts',
    summary: 'Save one page section’s heading and text (key = the section name)',
    body: sectionSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/services/:id/facts`,
    tag: 'Admin: service page parts',
    summary: 'Replace the quick facts',
    body: factsSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/services/:id/problems`,
    tag: 'Admin: service page parts',
    summary: 'Replace the problems list',
    body: problemsSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/services/:id/cards/:section`,
    tag: 'Admin: service page parts',
    summary: 'Replace the cards of one card section (section = which one)',
    body: cardsSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/services/:id/stages`,
    tag: 'Admin: service page parts',
    summary: 'Replace the stages',
    body: stagesSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/services/:id/integrations`,
    tag: 'Admin: service page parts',
    summary: 'Replace the integrations',
    body: integrationsSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/services/:id/process-steps`,
    tag: 'Admin: service page parts',
    summary: 'Replace the process steps',
    body: processStepsSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/services/:id/plans`,
    tag: 'Admin: service page parts',
    summary: 'Replace the plans (engagement models)',
    body: plansSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/services/:id/faqs`,
    tag: 'Admin: service page parts',
    summary: 'Replace the FAQs',
    body: faqsSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/services/:id/chat-scenarios`,
    tag: 'Admin: service page parts',
    summary: 'Replace the chat demo scenarios',
    body: chatScenariosSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/services/:id/extra-sections`,
    tag: 'Admin: service page parts',
    summary: 'Replace the extra sections',
    body: extraSectionsSchema,
    ...writer,
  },

  // ───────── Admin: case studies, sections ─────────
  {
    method: 'get',
    path: `${A}/case-studies`,
    tag: 'Admin: case studies',
    summary: 'Case studies list: q (client, headline, slug), status; each row has siteIds',
    description: LIST,
    query: caseStudiesListQuery,
    ...writer,
  },
  {
    method: 'get',
    path: `${A}/case-studies/:id`,
    tag: 'Admin: case studies',
    summary:
      'Everything the editor needs: main fields, metrics, heroFacts, slides, phases (the roadmap), siteIds',
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/case-studies`,
    tag: 'Admin: case studies',
    summary: 'Add a draft case study: slug, client, headline, summary. 409 SLUG_TAKEN',
    body: createCaseStudySchema,
    ok: 201,
    ...writer,
  },
  {
    method: 'patch',
    path: `${A}/case-studies/:id`,
    tag: 'Admin: case studies',
    summary: 'Basic, hero and showcase fields. 409 SLUG_TAKEN',
    description:
      'workId: the project (Work item) it is about, or null. 409 REFERENCE_ERROR: no such Work item.',
    body: patchCaseStudySchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/case-studies/:id/metrics`,
    tag: 'Admin: case studies',
    summary: 'The results, in order (max 12)',
    body: metricsSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/case-studies/:id/hero-facts`,
    tag: 'Admin: case studies',
    summary: 'The project facts under the hero, in order (max 12)',
    body: heroFactsSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/case-studies/:id/slides`,
    tag: 'Admin: case studies',
    summary: 'The showcase slides, in order (max 12)',
    body: slidesSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/case-studies/:id/roadmap`,
    tag: 'Admin: case studies',
    summary:
      'The whole roadmap at once: phases → sections (anchor, isDemoTarget) → blocks (17 types). Checked first; a 400 changes nothing',
    body: roadmapSchema,
    ...writer,
  },
  {
    method: 'get',
    path: `${A}/case-studies/:id/sites`,
    tag: 'Admin: case studies',
    summary: 'The websites that show it: { siteIds }',
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/case-studies/:id/sites`,
    tag: 'Admin: case studies',
    summary: 'The websites that show it ([] = none)',
    body: siteIdsSchema,
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/case-studies/:id/publish`,
    tag: 'Admin: case studies',
    summary: 'Put it live. 400 PUBLISH_INCOMPLETE { missing } without cover, alt, page headline or a section',
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/case-studies/:id/unpublish`,
    tag: 'Admin: case studies',
    summary: 'Take it offline (back to draft)',
    ...writer,
  },
  {
    method: 'delete',
    path: `${A}/case-studies/:id`,
    tag: 'Admin: case studies',
    summary: 'Delete it, its rows and its website rows',
    ...writer,
  },
  {
    method: 'get',
    path: `${A}/site-options`,
    tag: 'Admin: sites',
    summary: 'Websites available to content writers when assigning content',
    ...writer,
  },

  // ───────── Admin: solutions ─────────
  {
    method: 'get',
    path: `${A}/solution-groups`,
    tag: 'Admin: solution groups',
    summary: 'All groups, in order, with solutionCount and siteIds',
    ...writer,
  },
  {
    method: 'get',
    path: `${A}/solution-groups/:id`,
    tag: 'Admin: solution groups',
    summary: 'One group, with siteIds',
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/solution-groups`,
    tag: 'Admin: solution groups',
    summary: 'New group: a draft at the end, on no website yet',
    body: createGroupSchema,
    ok: 201,
    ...writer,
  },
  {
    method: 'patch',
    path: `${A}/solution-groups/:id`,
    tag: 'Admin: solution groups',
    summary: 'Change a group. 409 SLUG_TAKEN when the id or anchor is used',
    body: updateGroupSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/solution-groups/reorder`,
    tag: 'Admin: solution groups',
    summary: 'Every group id in the new order (also the order on every website)',
    body: reorderIdsSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/solution-groups/:id/solutions/reorder`,
    tag: 'Admin: solution groups',
    summary: 'Every solution id of the group in the new order',
    body: reorderIdsSchema,
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/solution-groups/:id/publish`,
    tag: 'Admin: solution groups',
    summary: 'Publish a group',
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/solution-groups/:id/unpublish`,
    tag: 'Admin: solution groups',
    summary: 'Unpublish a group',
    ...writer,
  },
  {
    method: 'get',
    path: `${A}/solution-groups/:id/sites`,
    tag: 'Admin: solution groups',
    summary: 'The websites the group is on',
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/solution-groups/:id/sites`,
    tag: 'Admin: solution groups',
    summary: 'The websites whose menu and /solutions show the group ([] = none)',
    body: siteIdsSchema,
    ...writer,
  },
  {
    method: 'delete',
    path: `${A}/solution-groups/:id`,
    tag: 'Admin: solution groups',
    summary: 'Delete an empty group. 409 GROUP_IN_USE while it has solutions',
    ...writer,
  },
  {
    method: 'get',
    path: `${A}/solutions`,
    tag: 'Admin: solutions',
    summary: 'Solutions, by group, with siteIds',
    query: solutionListQuery,
    description: LIST,
    ...writer,
  },
  {
    method: 'get',
    path: `${A}/solutions/:id`,
    tag: 'Admin: solutions',
    summary: 'One solution with every tab, for the editor',
    ...writer,
  },
  {
    method: 'get',
    path: `${A}/solutions/:id/preview`,
    tag: 'Admin: solutions',
    summary: 'The page as a website would get it (draft or not)',
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/solutions`,
    tag: 'Admin: solutions',
    summary: 'New solution: a draft at the end of its group, on no website yet',
    body: createSolutionSchema,
    ok: 201,
    ...writer,
  },
  {
    method: 'patch',
    path: `${A}/solutions/:id`,
    tag: 'Admin: solutions',
    summary: 'Change the main fields. A new group puts it at the end of that group',
    body: updateSolutionSchema,
    ...writer,
  },
  {
    method: 'delete',
    path: `${A}/solutions/:id`,
    tag: 'Admin: solutions',
    summary: 'Delete a solution, its lists and its mappings',
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/solutions/:id/publish`,
    tag: 'Admin: solutions',
    summary: 'Publish. 422 PAGE_INCOMPLETE without hero and CTA',
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/solutions/:id/unpublish`,
    tag: 'Admin: solutions',
    summary: 'Unpublish',
    ...writer,
  },
  {
    method: 'get',
    path: `${A}/solutions/:id/sites`,
    tag: 'Admin: solutions',
    summary: 'The websites it is on, and the websites its group is on',
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/solutions/:id/sites`,
    tag: 'Admin: solutions',
    summary: 'The websites that show it ([] = none)',
    body: siteIdsSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/solutions/:id/sections/:key`,
    tag: 'Admin: solutions',
    summary: 'One section heading (challenges, capabilities, process, results, faqs)',
    body: solutionSectionSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/solutions/:id/stats/:block`,
    tag: 'Admin: solutions',
    summary: 'Hero (max 4) or results (max 6) figures',
    body: statsSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/solutions/:id/challenges`,
    tag: 'Admin: solutions',
    summary: 'Challenges list',
    body: challengesSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/solutions/:id/capabilities`,
    tag: 'Admin: solutions',
    summary: '"What we build" list',
    body: capabilitiesSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/solutions/:id/process-steps`,
    tag: 'Admin: solutions',
    summary: 'Its process steps',
    body: solutionStepsSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/solutions/:id/faqs`,
    tag: 'Admin: solutions',
    summary: 'FAQ list',
    body: solutionFaqsSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/solutions/:id/services`,
    tag: 'Admin: solutions',
    summary: '"Services involved", in order',
    body: solutionServicesSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/solutions/:id/related`,
    tag: 'Admin: solutions',
    summary: 'Up to 3 related solutions, not itself',
    body: relatedSchema,
    ...writer,
  },

  // ───────── Admin: insights (blog) ─────────
  {
    method: 'get',
    path: `${A}/insight-categories`,
    tag: 'Admin: insight categories',
    summary: 'All categories, in order, with articleCount',
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/insight-categories`,
    tag: 'Admin: insight categories',
    summary: 'New category, at the end. 409 SLUG_TAKEN',
    body: createInsightCategorySchema,
    ok: 201,
    ...writer,
  },
  {
    method: 'patch',
    path: `${A}/insight-categories/:id`,
    tag: 'Admin: insight categories',
    summary: 'Change a category (colour #RRGGBB, null = purple). 409 SLUG_TAKEN',
    body: updateInsightCategorySchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/insight-categories/reorder`,
    tag: 'Admin: insight categories',
    summary: 'Every category id in the new order',
    body: insightReorderSchema,
    ...writer,
  },
  {
    method: 'delete',
    path: `${A}/insight-categories/:id`,
    tag: 'Admin: insight categories',
    summary: 'Delete an empty category. 409 CATEGORY_IN_USE while articles use it',
    ...writer,
  },
  {
    method: 'get',
    path: `${A}/insights`,
    tag: 'Admin: insights',
    summary: 'Articles, last changed first, with siteIds',
    query: insightsListQuery,
    description: LIST,
    ...writer,
  },
  {
    method: 'get',
    path: `${A}/insights/:id`,
    tag: 'Admin: insights',
    summary:
      'One article with every tab (blocks with table rows, faqs, related { id, slug, title, status }, siteIds)',
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/insights`,
    tag: 'Admin: insights',
    summary: 'New article: a draft on no website yet. 409 SLUG_TAKEN',
    body: createInsightSchema,
    ok: 201,
    ...writer,
  },
  {
    method: 'patch',
    path: `${A}/insights/:id`,
    tag: 'Admin: insights',
    summary: 'Basic, cover and SEO fields. 409 SLUG_TAKEN',
    body: patchInsightSchema,
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/insights/:id/mark-updated`,
    tag: 'Admin: insights',
    summary: '"Updated on" = today',
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/insights/:id/blocks`,
    tag: 'Admin: insights',
    summary: 'The whole body at once (max 200 blocks)',
    body: insightBlocksSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/insights/:id/faqs`,
    tag: 'Admin: insights',
    summary: 'The FAQ list (max 15)',
    body: insightFaqsSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/insights/:id/related`,
    tag: 'Admin: insights',
    summary: 'Up to 3 other articles, in order',
    body: insightRelatedSchema,
    ...writer,
  },
  {
    method: 'get',
    path: `${A}/insights/:id/sites`,
    tag: 'Admin: insights',
    summary: 'The websites that show it: { siteIds }',
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/insights/:id/sites`,
    tag: 'Admin: insights',
    summary: 'The websites that show it ([] = none)',
    body: siteIdsSchema,
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/insights/:id/publish`,
    tag: 'Admin: insights',
    summary: 'Publish. 400 PUBLISH_INCOMPLETE with details.missing (cover, cover alt, body, image alt)',
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/insights/:id/unpublish`,
    tag: 'Admin: insights',
    summary: 'Unpublish',
    ...writer,
  },
  {
    method: 'delete',
    path: `${A}/insights/:id`,
    tag: 'Admin: insights',
    summary: 'Delete an article and its mappings',
    ...writer,
  },

  // ───────── Admin: mappings ─────────
  {
    method: 'get',
    path: `${A}/mappings`,
    tag: 'Admin: mappings',
    summary: 'What one website shows (services, case studies, work, …), in order',
    description:
      'A page at a time in the website order (20 unless ?limit=, at most 100): send meta.nextCursor or meta.prevCursor back as ?cursor=. entity: { title, slug, status } of each item; status is draft, published or archived (null when the item was deleted). With entityType, meta.counts { featured, onHome } counts the live items switched on. ?entityIds=a,b: only these (at most 100).',
    query: mappingListQuery,
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/mappings`,
    tag: 'Admin: mappings',
    summary: 'Show one item on a website',
    description:
      "Only live content can be switched on: isFeatured or isOnHome on a draft or archived item → 400 (details path isFeatured / isOnHome); taking an item offline switches both off on every website. Limits per website, counting live items only: service categories and reviews featured (home page) at most 6; insights featured (Editor's pick) at most 1; insights isOnHome (home page) at most 6. One more → 400 FEATURED_LIMIT or HOME_LIMIT. isOnHome is only for insights (400 on other types).",
    body: attachSchema,
    ok: 201,
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/mappings/bulk`,
    tag: 'Admin: mappings',
    summary: 'Show many items on a website at once',
    body: bulkAttachSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/mappings/reorder`,
    tag: 'Admin: mappings',
    summary: 'New order of a website’s items',
    body: reorderSchema,
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/mappings/:id/move`,
    tag: 'Admin: mappings',
    summary: 'Move one item up or down in the website order (also across a page break)',
    description:
      'Swaps it with the item just before (up) or after (down) it. At the top or the bottom nothing changes: data.moved is false.',
    body: moveSchema,
    ...writer,
  },
  {
    method: 'patch',
    path: `${A}/mappings/:id`,
    tag: 'Admin: mappings',
    summary: 'Change one item on a website (e.g. featured)',
    description:
      "Only live content can be switched on: isFeatured or isOnHome on a draft or archived item → 400 (details path isFeatured / isOnHome); taking an item offline switches both off on every website. Limits per website, counting live items only: service categories and reviews featured (home page) at most 6; insights featured (Editor's pick) at most 1; insights isOnHome (home page) at most 6. One more → 400 FEATURED_LIMIT or HOME_LIMIT. isOnHome is only for insights (400 on other types).",
    body: updateMappingSchema,
    ...writer,
  },
  {
    method: 'delete',
    path: `${A}/mappings/:id`,
    tag: 'Admin: mappings',
    summary: 'Stop showing an item on a website',
    ...writer,
  },

  // ───────── Admin: revalidation ─────────
  {
    method: 'get',
    path: `${A}/revalidation/logs`,
    tag: 'Admin: revalidation',
    summary: 'Log of “refresh your cache” calls to the websites, newest first',
    description: LIST,
    query: revalidationLogsQuery,
    ...superAdmin,
  },
  {
    method: 'post',
    path: `${A}/revalidation/:siteId`,
    tag: 'Admin: revalidation',
    summary: 'Tell one website to refresh now (no tags = the whole site); waits for its answer',
    body: revalidateBodySchema,
    ...superAdmin,
  },

  // ───────── Admin: leads ─────────
  {
    method: 'get',
    path: `${A}/leads`,
    tag: 'Admin: leads',
    summary: 'Leads list, newest first; filter by site, status, CRM sync, promo email, dates, search',
    description: LIST,
    query: leadListQuery,
    ...leadsMgr,
  },
  {
    method: 'get',
    path: `${A}/leads/form-options/:siteId`,
    tag: 'Admin: leads',
    summary: 'Get the main services and budget choices for one website’s lead form',
    ...leadsMgr,
  },
  {
    method: 'put',
    path: `${A}/leads/form-options/:siteId`,
    tag: 'Admin: leads',
    summary: 'Set the main services and budget choices for one website’s lead form',
    body: leadFormSettingsSchema,
    ...leadsMgr,
  },
  {
    method: 'get',
    path: `${A}/leads/sites`,
    tag: 'Admin: leads',
    summary: 'Websites for the leads filter (no keys)',
    ...leadsMgr,
  },
  {
    method: 'get',
    path: `${A}/leads/export.csv`,
    tag: 'Admin: leads',
    summary: 'Download the filtered leads as CSV (opens in Excel)',
    query: leadListQuery,
    produces: 'csv',
    ...leadsMgr,
  },
  {
    method: 'get',
    path: `${A}/leads/export.xlsx`,
    tag: 'Admin: leads',
    summary: 'Download the filtered leads as an Excel file',
    query: leadListQuery,
    produces: 'xlsx',
    ...leadsMgr,
  },
  { method: 'get', path: `${A}/leads/:id`, tag: 'Admin: leads', summary: 'One lead', ...leadsMgr },
  {
    method: 'patch',
    path: `${A}/leads/:id`,
    tag: 'Admin: leads',
    summary: 'Change a lead’s status (NEW, PROCESSED, ARCHIVED)',
    body: updateLeadSchema,
    ...leadsMgr,
  },
  {
    method: 'post',
    path: `${A}/leads/:id/retry-sync`,
    tag: 'Admin: leads',
    summary: 'Send a lead to the CRM again',
    description: '409 ALREADY_SYNCED when it is already there.',
    ok: 202,
    ...leadsMgr,
  },

  // ───────── Admin: promotional email ─────────
  {
    method: 'get',
    path: `${A}/email/status`,
    tag: 'Admin: email',
    summary: 'Can the server send right now? (needs RESEND_API_KEY and MARKETING_FROM)',
    ...leadsMgr,
  },
  {
    method: 'get',
    path: `${A}/email/templates`,
    tag: 'Admin: email',
    summary: 'Email templates',
    ...leadsMgr,
  },
  {
    method: 'get',
    path: `${A}/email/templates/:id`,
    tag: 'Admin: email',
    summary: 'One template',
    ...leadsMgr,
  },
  {
    method: 'post',
    path: `${A}/email/templates`,
    tag: 'Admin: email',
    summary: 'Add a template',
    body: templateSchema,
    ok: 201,
    ...leadsMgr,
  },
  {
    method: 'put',
    path: `${A}/email/templates/:id`,
    tag: 'Admin: email',
    summary: 'Change a template',
    body: templateSchema,
    ...leadsMgr,
  },
  {
    method: 'delete',
    path: `${A}/email/templates/:id`,
    tag: 'Admin: email',
    summary: 'Delete a template (sent campaigns keep their copy)',
    ...leadsMgr,
  },
  {
    method: 'post',
    path: `${A}/email/templates/preview`,
    tag: 'Admin: email',
    summary: 'Draw a template for a sample person (subject + HTML); sends nothing',
    body: templateSchema,
    ...leadsMgr,
  },
  {
    method: 'post',
    path: `${A}/email/templates/:id/test`,
    tag: 'Admin: email',
    summary: 'Send the saved template once to one address, with [Test] in the subject',
    body: testEmailSchema,
    ...leadsMgr,
  },
  {
    method: 'post',
    path: `${A}/email/campaigns/count`,
    tag: 'Admin: email',
    summary: 'How many people would get it: picked leads or a lead filter',
    description:
      '`picked` = leads chosen, `canEmail` = those who agreed to offers, are not unsubscribed, counted once per address.',
    body: audienceSchema,
    ...leadsMgr,
  },
  {
    method: 'post',
    path: `${A}/email/campaigns`,
    tag: 'Admin: email',
    summary: 'Send a template to picked leads or a lead filter',
    description:
      'Copies the template, queues one recipient per address and sends in the background (batches of 100). 409 EMAIL_SENDING_OFF without the email settings; 400 NO_RECIPIENTS when nobody can get it.',
    body: createCampaignSchema,
    ok: 201,
    ...leadsMgr,
  },
  {
    method: 'get',
    path: `${A}/email/campaigns`,
    tag: 'Admin: email',
    summary: 'Sent campaigns, newest first, with counts',
    description: LIST,
    query: paginationQuery,
    ...leadsMgr,
  },
  {
    method: 'get',
    path: `${A}/email/campaigns/:id`,
    tag: 'Admin: email',
    summary: 'One campaign with a count per status and whether it is sending now',
    ...leadsMgr,
  },
  {
    method: 'get',
    path: `${A}/email/campaigns/:id/recipients`,
    tag: 'Admin: email',
    summary: 'The people of one campaign with their status; filter by status, search',
    description: LIST,
    query: recipientListQuery,
    ...leadsMgr,
  },
  {
    method: 'post',
    path: `${A}/email/campaigns/:id/retry`,
    tag: 'Admin: email',
    summary: 'Send again to everyone who failed or is still waiting',
    ok: 202,
    ...leadsMgr,
  },
  {
    method: 'post',
    path: `${A}/email/campaigns/:id/recipients/:rid/resend`,
    tag: 'Admin: email',
    summary: 'Send again to one person',
    ok: 202,
    ...leadsMgr,
  },
  {
    method: 'get',
    path: `${P}/work`,
    tag: 'Public: Work',
    summary: 'Every live project card of this site, in its Mappings order',
    description: `data: [{ slug, title, tagline, summary, hasPage (link the card to /work/<slug> only when true), liveUrl, screenshot: { src, alt, width: null, height: null } | null (width and height are no longer asked for), theme, size: { from, to } | null (slugs from Work → Catalog → Project sizes), createdAt (the day it was added: "Newest" sorts by it), launchedOn (the same day, kept for older sites), updatedAt, featured, industries: [{ slug, name }], features: [{ slug, name, icon }], platforms: [{ slug, name, logo }], builtWith: [{ slug, name, logo }], integrations: [{ slug, name, logo }] }]. Not paged (for the sitemap, the home page and older sites); the /work grid uses /work/cards. ?featured=true = Featured in Mappings → Work; ?industry=<slug of /work/industries>. logo is a URL or null (show the name). Tag every Work fetch \`work\`. ${SITE_CONTENT}`,
    query: workPublicListQuery,
    ...site,
  },
  {
    method: 'get',
    path: `${P}/work/cards`,
    tag: 'Public: Work',
    summary: 'The /work grid: 12 cards a page, searched, filtered and sorted on the server',
    description: `data: [{ slug, hasPage (link to /work/<slug> and show View Details only when true), title, summary (as written, or "Built with A, B and C, featuring …"), featuredImage { src, alt } | null, industries [{ slug, name }], platforms [{ slug, name, logo }] (the Platforms & stack tab: platforms, then the tools it is built with), plugins [{ slug, name, logo }], liveSite { url, domain } | null }]. meta: { total (how many match in all: "Showing 12 of 30"), nextCursor, hasMore }. ?q= (2-100 characters) searches the name, its lines, industries, features, platforms and tools, and plugins. ?industry=, ?platform=, ?plugin= take a slug from /work/filters; together they all must match; an unknown slug gives no cards. ?sort=newest (default: the day it was added, newest first) or az (by name). ?limit= 1-48, default 12. The next page: the same query plus &cursor=<meta.nextCursor>; a cursor of another sort or a bad one is 400 VALIDATION_ERROR on cursor. logo is a URL or null (show the name). Tag: \`work\`. ${SITE_CONTENT}`,
    query: workCardsQuery,
    ...site,
  },
  {
    method: 'get',
    path: `${P}/work/featured`,
    tag: 'Public: Work',
    summary: 'The home page projects: at most 4',
    description:
      'The projects featured for this site in Mappings → Work (Mappings allows at most 4), live, in its order. data: the same cards as /work/cards. [] when none is featured. Tag: `work`.',
    ...site,
  },
  {
    method: 'get',
    path: `${P}/work/filters`,
    tag: 'Public: Work',
    summary: 'What the /work filters offer, with counts',
    description:
      'data: { total (all live projects here: the "All industries" count), industries [{ slug, name, count }] (admin order), platforms [{ slug, name, logo, count }] and plugins [{ slug, name, logo, count }] (most used first), popular [{ slug, name, logo, count, param: platform | plugin }] (the 6 most used: send ?<param>=<slug> to /work/cards) }. Only what at least one live project here has. Tag: `work`.',
    ...site,
  },
  {
    method: 'get',
    path: `${P}/work/industries`,
    tag: 'Public: Work',
    summary: 'The industry filter: [{ slug, name, count }] of this site’s live projects',
    description: 'Only industries with at least one live project here, in the admin order. Tag: `work`.',
    ...site,
  },
  {
    method: 'get',
    path: `${P}/work/:slug`,
    tag: 'Public: Work',
    summary: 'One project page',
    description:
      'Only what the page shows, section by section, each heading as written in the dashboard. { slug, title, seo { title, description, image { src, alt } | null }, featuredImage { src, alt } | null, heroSection { industries [{ slug, name }], title, tagline, text, caseStudy { slug, label } | null, liveSite { url, domain, label } | null, slides [{ src, alt, caption }] (the slider images, else the featured image), facts { industries { label, items, builtFor { label, text } | null }, platforms { label, items [{ slug, name, logo }], note, theme { label, value } | null }, size { label, from, to, scale [{ slug, name }] } | null, builtWith { label, items [{ slug, name, logo, kind: technology | plugin }], total, seeAllLabel }, features { label, items [{ slug, name, icon }] } } }, overviewSection { eyebrow, title, titleAccent, text, caseStudy { slug, label } | null (only when it is live here), scope { label, linkLabel } }, workflowSection { eyebrow, title, titleAccent, intro, steps [{ icon, title, description }] } ([] = no section), stackSection { eyebrow, title, titleAccent, intro, items [{ slug, name, logo, role: platform | built_with, layer, summary, whyUsed, compareNote, alternatives [] }] } (platforms first), pluginSection { eyebrow, title, titleAccent, intro, groups [{ slug, stage, name, description, icon, items [{ slug, name, logo, note }] }] } (a card with no plugins is left out), faqSection { eyebrow, title, titleAccent, intro, cta { avatar { src, alt } | null, title, text, button { label, href }, link { label, href } | null }, items [{ question, answer }] }, caseStudies [{ slug, client, headline, summary, cover, metrics (first 3) }] (live here), previous / next { slug, title, industries, platforms (first 3), featuredImage } | null (in the Mappings order), similar [the same, up to 3: hand-picked first, then the most alike] }. Only projects whose page is published are linked. 404 NOT_FOUND when missing, a draft, its page is not published or it is not on this site. Tags: `work`, `work:<slug>`.',
    ...site,
  },
  {
    method: 'get',
    path: `${A}/work`,
    tag: 'Admin: Work',
    summary: 'List Work items',
    query: workListQuery,
    description: LIST,
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/work`,
    tag: 'Admin: Work',
    summary: 'Create a draft project with its title, slug and optional tagline',
    body: createWorkSchema,
    ok: 201,
    ...writer,
  },
  {
    method: 'get',
    path: `${A}/work/:id`,
    tag: 'Admin: Work',
    summary: 'Full Work item content and website mappings',
    ...writer,
  },
  {
    method: 'patch',
    path: `${A}/work/:id`,
    tag: 'Admin: Work',
    summary:
      'Update the fields and lists a tab sends (catalog picks by id, in order; platforms / builtWith with their text on this project)',
    body: updateWorkSchema,
    ...writer,
  },
  {
    method: 'get',
    path: `${A}/work/:id/sites`,
    tag: 'Admin: Work',
    summary: 'Get the websites that show this Work item',
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/work/:id/sites`,
    tag: 'Admin: Work',
    summary: 'Set the websites that show this Work item',
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/work/:id/publish`,
    tag: 'Admin: Work',
    summary: 'Put the card live on /work (needs the featured image and an industry, else 400 on the field)',
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/work/:id/unpublish`,
    tag: 'Admin: Work',
    summary: 'Take the card offline (draft): it leaves its Featured places, and the page goes with it',
    ...writer,
  },
  {
    method: 'get',
    path: `${A}/work/options`,
    tag: 'Admin: Work',
    summary: 'Every project: id, slug, title, status (the Similar projects picker)',
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/work/:id/page/publish`,
    tag: 'Admin: Work',
    summary: 'Publish the page /work/<slug>: it shows once the card is live too (needs what the card needs)',
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/work/:id/page/unpublish`,
    tag: 'Admin: Work',
    summary: 'Hide the page: the card stays live and stops linking to it',
    ...writer,
  },
  {
    method: 'delete',
    path: `${A}/work/:id`,
    tag: 'Admin: Work',
    summary: 'Delete a Work item and its mappings',
    ...writer,
  },
  {
    method: 'get',
    path: `${A}/work-categories`,
    tag: 'Admin: Work',
    summary: 'List Work categories',
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/work-categories`,
    tag: 'Admin: Work',
    summary: 'Create a Work category',
    body: workCategorySchema,
    ok: 201,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/work-categories/reorder`,
    tag: 'Admin: Work',
    summary: 'Set Work category display order',
    ...writer,
  },
  {
    method: 'get',
    path: `${A}/work-categories/:id`,
    tag: 'Admin: Work',
    summary: 'Get one Work category',
    ...writer,
  },
  {
    method: 'patch',
    path: `${A}/work-categories/:id`,
    tag: 'Admin: Work',
    summary: 'Update a Work category',
    body: updateWorkCategorySchema,
    ...writer,
  },
  {
    method: 'delete',
    path: `${A}/work-categories/:id`,
    tag: 'Admin: Work',
    summary: 'Delete an unused Work category',
    ...writer,
  },
  {
    method: 'get',
    path: `${A}/work-sizes`,
    tag: 'Admin: Work',
    summary: 'List project sizes, smallest first, with how many projects use each',
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/work-sizes`,
    tag: 'Admin: Work',
    summary: 'Add a project size (it goes last)',
    body: workSizeSchema,
    ok: 201,
    ...writer,
  },
  {
    method: 'get',
    path: `${A}/work-sizes/:id`,
    tag: 'Admin: Work',
    summary: 'One project size',
    ...writer,
  },
  {
    method: 'patch',
    path: `${A}/work-sizes/:id`,
    tag: 'Admin: Work',
    summary: 'Rename a project size: every project page that shows it refreshes',
    body: updateWorkSizeSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/work-sizes/reorder`,
    tag: 'Admin: Work',
    summary: 'Set the size order (the meter’s steps): { ids } with every id once',
    ...writer,
  },
  {
    method: 'delete',
    path: `${A}/work-sizes/:id`,
    tag: 'Admin: Work',
    summary: 'Delete a size no project uses (409 IN_USE otherwise)',
    ...writer,
  },
  {
    method: 'get',
    path: `${A}/work-technologies`,
    tag: 'Admin: Work',
    summary: 'List technologys with how many projects pick each (?q= searches)',
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/work-technologies`,
    tag: 'Admin: Work',
    summary: 'Add a technology',
    body: workTechnologySchema,
    ok: 201,
    ...writer,
  },
  {
    method: 'get',
    path: `${A}/work-technologies/:id`,
    tag: 'Admin: Work',
    summary: 'One technology',
    ...writer,
  },
  {
    method: 'patch',
    path: `${A}/work-technologies/:id`,
    tag: 'Admin: Work',
    summary: 'Update a technology: every project page that shows it refreshes',
    body: updateWorkTechnologySchema,
    ...writer,
  },
  {
    method: 'delete',
    path: `${A}/work-technologies/:id`,
    tag: 'Admin: Work',
    summary: 'Delete a technology no project picks (409 IN_USE otherwise)',
    ...writer,
  },
  {
    method: 'get',
    path: `${A}/work-integrations`,
    tag: 'Admin: Work',
    summary: 'List plugins with how many projects pick each (?q= searches)',
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/work-integrations`,
    tag: 'Admin: Work',
    summary: 'Add a plugin',
    body: workIntegrationSchema,
    ok: 201,
    ...writer,
  },
  {
    method: 'get',
    path: `${A}/work-integrations/:id`,
    tag: 'Admin: Work',
    summary: 'One plugin',
    ...writer,
  },
  {
    method: 'patch',
    path: `${A}/work-integrations/:id`,
    tag: 'Admin: Work',
    summary: 'Update a plugin: every project page that shows it refreshes',
    body: updateWorkIntegrationSchema,
    ...writer,
  },
  {
    method: 'delete',
    path: `${A}/work-integrations/:id`,
    tag: 'Admin: Work',
    summary: 'Delete a plugin no project picks (409 IN_USE otherwise)',
    ...writer,
  },
  // ───────── Reviews ─────────
  {
    method: 'get',
    path: `${P}/reviews`,
    tag: 'Public: reviews',
    summary: 'Published reviews mapped to this site, in display order, a page at a time (12 unless ?limit=)',
    description:
      "data: [{ id, name, project (its live Work item’s title), quote, rating 1-5, avatarUrl, tone (p|s|t nearest to color), color (#RRGGBB or null), featured }], meta: { nextCursor, hasMore }. Cursor pagination: ?limit= (1-100, default 12), then the same query plus &cursor=<meta.nextCursor> until nextCursor is null. A review added meanwhile never shifts or repeats the next page. A bad limit or cursor is 400 VALIDATION_ERROR on that field. Order and featured: this site's Mappings → Reviews. Shape: exprovia-web-frontend src/schemas/review.schema.ts. Tag: `reviews`.",
    query: publicReviewsQuery,
    ...site,
  },
  {
    method: 'get',
    path: `${P}/reviews/featured`,
    tag: 'Public: reviews',
    summary: 'The home page reviews: featured for this site, in display order, at most 6',
    description:
      "The same shape as GET /reviews, only the reviews featured in this site's Mappings → Reviews (at most 6). Tag: `reviews`.",
    ...site,
  },
  {
    method: 'get',
    path: `${P}/reviews/summary`,
    tag: 'Public: reviews',
    summary: 'Average rating and count of the reviews this site shows',
    description:
      '{ average, count }: average of the published reviews mapped to this site, one decimal (4.9); null when there is none. Tag: `reviews`.',
    ...site,
  },
  {
    method: 'get',
    path: `${A}/reviews`,
    tag: 'Admin: reviews',
    summary: 'List reviews (each with its siteIds)',
    query: reviewListQuery,
    description: LIST,
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/reviews`,
    tag: 'Admin: reviews',
    summary: 'Add a review (a draft, on no website yet)',
    body: createReviewSchema,
    ...writer,
  },
  { method: 'get', path: `${A}/reviews/:id`, tag: 'Admin: reviews', summary: 'One review', ...writer },
  {
    method: 'patch',
    path: `${A}/reviews/:id`,
    tag: 'Admin: reviews',
    summary: 'Change a review',
    body: updateReviewSchema,
    ...writer,
  },
  {
    method: 'put',
    path: `${A}/reviews/:id/sites`,
    tag: 'Admin: reviews',
    summary: 'The websites that show it',
    body: siteIdsSchema,
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/reviews/:id/publish`,
    tag: 'Admin: reviews',
    summary: 'Put a review live',
    ...writer,
  },
  {
    method: 'post',
    path: `${A}/reviews/:id/unpublish`,
    tag: 'Admin: reviews',
    summary: 'Take a review offline',
    ...writer,
  },
  {
    method: 'delete',
    path: `${A}/reviews/:id`,
    tag: 'Admin: reviews',
    summary: 'Delete a review',
    ...writer,
  },
  // ───────── Public: careers ─────────
  {
    method: 'get',
    path: `${P}/careers/departments`,
    tag: 'Public: careers',
    summary: 'The job board tabs: every department, in order',
    description:
      '`{ items: [{ id, label, tone, order }] }`. id is the department slug (the `department` filter of /careers/jobs and the `department` of a job). tone is p, s or t. Tag: `careers`. Cached for 5 minutes.',
    ...site,
  },
  {
    method: 'get',
    path: `${P}/careers/jobs`,
    tag: 'Public: careers',
    summary: 'The job board: open jobs of this site, newest posted first',
    description:
      'Open = published, closesAt today or later in UTC (or null), and on this website. `{ items, nextCursor, total }`; each item is a job card (every field of /careers/jobs/:slug except about, responsibilities, requirements, niceToHave, questions and seo). Filters: department (a department id), workplace (Remote | Hybrid | On-site), employment (Full-time | Part-time | Contract | Internship), q (2–100 characters: title or a skill), exclude (a job slug, for "Other open positions"). limit 1–100 (default 20); next page: the same query plus &cursor=<nextCursor>. A wrong value is 400 VALIDATION_ERROR on that field. Tags: `career-jobs`. Cached for 5 minutes.',
    query: publicJobsQuery,
    ...site,
  },
  {
    method: 'get',
    path: `${P}/careers/jobs/:slug`,
    tag: 'Public: careers',
    summary: 'One open job (the job page)',
    description:
      'slug, title, department, location, workplace, employment, level, experience, salary (string or null), baseSalary { currency, min, max, unit } or null, jobLocation { city, region, country } or null, remoteCountries (ISO-2), postedAt, closesAt (YYYY-MM-DD, null = no end), urgent, summary, about[], responsibilities[], requirements[], niceToHave[], skills[], questions [{ id, label, type, required, options?, maxLength? }], seo { title, description }. 404 JOB_NOT_FOUND: a draft, closed, archived or unknown job, one past its closing day, or one this website does not show. Tag: `career-job:<slug>`.',
    ...site,
  },

  {
    method: 'get',
    path: `${P}/careers/page`,
    tag: 'Public: careers',
    summary: 'The careers page (/careers): texts, lists and stats',
    description:
      'seo { title, description, indexable }, hero { kickHiring ({count}), kickNone, title, titleHighlight, text, gallery [{ image { url, alt, width, height }, chip { icon, text } | null }] (3), statsLink { small, label } }, stats { openJobs, hiringTeams, remoteJobs } (counted from the open jobs), openings { kick, title, text }, openApplication { enabled, title, text, buttonLabel, email | null }, benefits { kick, title, text, items [{ title, text, icon, tone }] }, why { kick, title, text, image | null, caption { title, text }, reasons [] }, values { kick, title, text, items [] }, process { kick, title, text, steps [{ title, text, focus, icon, tone }], finish { title, text } }, faq { kick, title, text, items [{ question, answer }] }, jobPage { sections { about, responsibilities, requirements, niceToHave, skills, offer, overview, process, others }, apply { kick, title ({job}), text, checklist [{ title, text, icon }], emailNote ({email}) } }. An empty text means: leave that line out. icon: a react-icons lu name. tone: p, s or t. 404 NOT_FOUND: this website has no careers page. Tag: `careers`. Cached for 5 minutes.',
    ...site,
  },
  {
    method: 'get',
    path: `${P}/careers/application-form`,
    tag: 'Public: careers',
    summary: 'The application form: fields, questions, CV rules, consent',
    description:
      "fields [{ name, label, placeholder, required, enabled, maxLength }] for fullName, email, phone, location, linkedinUrl, portfolioUrl, coverLetter (in the order to show; fullName and email are always required), questions [{ id, label, type, required, options?, maxLength? }] (on every application of this website, before the job's own), cv { label, required: true, maxBytes: 5242880, types: [pdf, doc, docx], hint }, consent { text, version } | null, success { title, text }. 404 NOT_FOUND: this website has no form. Tag: `careers`. Cached for 5 minutes.",
    ...site,
  },

  {
    method: 'post',
    path: `${P}/careers/applications`,
    tag: 'Public: careers',
    summary: 'Send an application (multipart, from the website server)',
    description:
      'multipart/form-data, sent by the website\'s server (never the browser: the site key stays secret), with x-forwarded-for = the applicant\'s IP and user-agent. Fields: job (a job slug, open-application, or none = open application), fullName, email, phone, location, linkedinUrl, portfolioUrl, coverLetter, answers (a JSON object: question id → text, number, true/false, or a list for checkboxes), consent = "true", cv (the file: PDF, DOC or DOCX, at most 5 MB; its bytes decide the type, a Word file with macros is refused, ClamAV scans it), website (hidden bot trap, keep empty). Other keys and jobTitle are ignored. 201 { id, reference }. Errors: 400 VALIDATION_ERROR with details and fields (by path: fullName, answers.<id>, cv); 404 JOB_CLOSED (closed, past its day, not on this site, or open applications are off); 409 DUPLICATE_APPLICATION (same email and job within 30 days); 413 / 415 INVALID_FILE; 429 RATE_LIMITED + Retry-After (5 an hour per applicant IP, 3 a day per email); 503 SERVICE_UNAVAILABLE (CV storage or virus scan down: try again later).',
    ...site,
    ok: 201,
  },

  // ───────── Admin: careers ─────────
  {
    method: 'get',
    path: `${A}/careers/departments`,
    tag: 'Admin: careers',
    summary: 'Departments in order, each with jobCount',
    ...hr,
  },
  {
    method: 'post',
    path: `${A}/careers/departments`,
    tag: 'Admin: careers',
    summary: 'Add a department (at the end)',
    body: departmentSchema,
    ok: 201,
    ...hr,
  },
  {
    method: 'put',
    path: `${A}/careers/departments/reorder`,
    tag: 'Admin: careers',
    summary: 'Put the departments in a new order (every id once)',
    body: reorderIdsSchema,
    ...hr,
  },
  {
    method: 'get',
    path: `${A}/careers/departments/:id`,
    tag: 'Admin: careers',
    summary: 'One department',
    ...hr,
  },
  {
    method: 'patch',
    path: `${A}/careers/departments/:id`,
    tag: 'Admin: careers',
    summary: 'Change a department',
    body: updateDepartmentSchema,
    ...hr,
  },
  {
    method: 'delete',
    path: `${A}/careers/departments/:id`,
    tag: 'Admin: careers',
    summary: 'Delete a department (409 DEPARTMENT_IN_USE while a job uses it)',
    ...hr,
  },
  {
    method: 'get',
    path: `${A}/careers/jobs`,
    tag: 'Admin: careers',
    summary: 'List jobs (archived only with ?status=archived)',
    query: adminJobListQuery,
    description: LIST,
    ...hr,
  },
  {
    method: 'post',
    path: `${A}/careers/jobs`,
    tag: 'Admin: careers',
    summary: 'Start a job (a draft, on no website yet)',
    body: createJobSchema,
    ok: 201,
    ...hr,
  },
  {
    method: 'get',
    path: `${A}/careers/jobs/:id`,
    tag: 'Admin: careers',
    summary: 'One job with its lists, questions and siteIds',
    ...hr,
  },
  {
    method: 'patch',
    path: `${A}/careers/jobs/:id`,
    tag: 'Admin: careers',
    summary: 'Change a job (only the fields sent)',
    body: updateJobSchema,
    ...hr,
  },
  {
    method: 'put',
    path: `${A}/careers/jobs/:id/lists/:list`,
    tag: 'Admin: careers',
    summary:
      'Save one list whole: about, responsibilities, requirements, nice-to-have, skills or remote-countries',
    description: '`{ items: string[] }` in the order to show them. remote-countries: ISO-2 codes.',
    ...hr,
  },
  {
    method: 'put',
    path: `${A}/careers/jobs/:id/questions`,
    tag: 'Admin: careers',
    summary: "Save the job's own application questions",
    body: questionsSchema,
    ...hr,
  },
  {
    method: 'put',
    path: `${A}/careers/jobs/:id/sites`,
    tag: 'Admin: careers',
    summary: 'The websites that show it (while it is open)',
    body: siteIdsSchema,
    ...hr,
  },
  {
    method: 'post',
    path: `${A}/careers/jobs/:id/duplicate`,
    tag: 'Admin: careers',
    summary: 'Copy a job as a new draft (no websites, no dates)',
    body: duplicateJobSchema,
    ok: 201,
    ...hr,
  },
  {
    method: 'post',
    path: `${A}/careers/jobs/:id/publish`,
    tag: 'Admin: careers',
    summary: 'Put a job live (posted day: today when empty)',
    ...hr,
  },
  {
    method: 'post',
    path: `${A}/careers/jobs/:id/close`,
    tag: 'Admin: careers',
    summary: 'Close a published job: no more applications',
    ...hr,
  },
  {
    method: 'post',
    path: `${A}/careers/jobs/:id/archive`,
    tag: 'Admin: careers',
    summary: 'Archive a job',
    ...hr,
  },
  {
    method: 'post',
    path: `${A}/careers/jobs/:id/unpublish`,
    tag: 'Admin: careers',
    summary: 'Back to draft',
    ...hr,
  },
  {
    method: 'delete',
    path: `${A}/careers/jobs/:id`,
    tag: 'Admin: careers',
    summary: 'Delete a draft that was never published (409 JOB_NOT_DRAFT otherwise)',
    ...hr,
  },
  {
    method: 'get',
    path: `${A}/careers/page/:siteId`,
    tag: 'Admin: careers',
    summary: "A website's careers page: its fields and lists (saved: false = not made yet)",
    ...hr,
  },
  {
    method: 'patch',
    path: `${A}/careers/page/:siteId`,
    tag: 'Admin: careers',
    summary: "Change the careers page's own fields (only those sent); makes the page if needed",
    description: 'The why picture, with width and height, must be 4:5 and at least 1200×1500.',
    body: pageSchema,
    ...hr,
  },
  {
    method: 'put',
    path: `${A}/careers/page/:siteId/lists/:list`,
    tag: 'Admin: careers',
    summary:
      'Save one list of the careers page whole: gallery, benefits, reasons, values, process-steps, faqs or checklist',
    description:
      '`{ items: [...] }` in order. gallery: exactly 3 (or none) { imageUrl, imageAlt, imageWidth, imageHeight, chipIcon, chipText }, 3:2 and at least 1600×1067. benefits, reasons, values: { title, text, icon, tone }. process-steps: the same plus focus. faqs: { question, answer }. checklist: { title, text, icon }.',
    ...hr,
  },
  {
    method: 'get',
    path: `${A}/careers/form/:siteId`,
    tag: 'Admin: careers',
    summary: "A website's application form: texts, 7 fields, questions, CV rules, consent and its history",
    ...hr,
  },
  {
    method: 'patch',
    path: `${A}/careers/form/:siteId`,
    tag: 'Admin: careers',
    summary: 'Change the CV label and hint and the thank-you texts',
    body: formSettingsSchema,
    ...hr,
  },
  {
    method: 'put',
    path: `${A}/careers/form/:siteId/fields`,
    tag: 'Admin: careers',
    summary: 'Save the 7 usual fields (each once, in order); full name and email stay on and required',
    body: formFieldsSchema,
    ...hr,
  },
  {
    method: 'put',
    path: `${A}/careers/form/:siteId/questions`,
    tag: 'Admin: careers',
    summary: 'Save the questions on every application of this website',
    body: questionsSchema,
    ...hr,
  },
  {
    method: 'get',
    path: `${A}/careers/form/:siteId/consent`,
    tag: 'Admin: careers',
    summary: 'Every consent version, newest first',
    ...hr,
  },
  {
    method: 'post',
    path: `${A}/careers/form/:siteId/consent`,
    tag: 'Admin: careers',
    summary: 'A new consent version (400 when the text is the same as now)',
    body: consentSchema,
    ok: 201,
    ...hr,
  },
  {
    method: 'get',
    path: `${A}/careers/applications`,
    tag: 'Admin: careers',
    summary: 'The applications inbox, newest first',
    description: LIST,
    query: applicationListQuery,
    ...hr,
  },
  {
    method: 'get',
    path: `${A}/careers/applications/jobs`,
    tag: 'Admin: careers',
    summary: 'Jobs that have applications, with how many: the job filter (jobId null = open applications)',
    ...hr,
  },
  {
    method: 'get',
    path: `${A}/careers/applications/export.csv`,
    tag: 'Admin: careers',
    summary: 'The applications of the same filters as CSV (at most 10 000)',
    query: applicationListQuery,
    produces: 'csv',
    ...hr,
  },
  {
    method: 'get',
    path: `${A}/careers/applications/export.xlsx`,
    tag: 'Admin: careers',
    summary: 'The same export as an Excel file',
    query: applicationListQuery,
    produces: 'xlsx',
    ...hr,
  },
  {
    method: 'get',
    path: `${A}/careers/applications/:id`,
    tag: 'Admin: careers',
    summary: 'One application: its fields, answers, history, notes and sent emails',
    ...hr,
  },
  {
    method: 'patch',
    path: `${A}/careers/applications/:id`,
    tag: 'Admin: careers',
    summary: 'Change the status, rating or reviewer (null clears the last two)',
    description:
      'Only the fields sent change, and each real change is one line in the history. No email is sent. assignedTo must be an active HR user or super admin.',
    body: updateApplicationSchema,
    ...hr,
  },
  {
    method: 'post',
    path: `${A}/careers/applications/:id/notes`,
    tag: 'Admin: careers',
    summary: 'Add a note (the applicant never sees it)',
    body: applicationNoteSchema,
    ok: 201,
    ...hr,
  },
  {
    method: 'get',
    path: `${A}/careers/applications/:id/cv`,
    tag: 'Admin: careers',
    summary: 'Download the CV (written in the history)',
    description:
      'The file as an attachment, never cached. 404 CV_MISSING: the file is not on the server any more.',
    produces: 'file',
    ...hr,
  },
  {
    method: 'get',
    path: `${A}/careers/applications/:id/email-draft`,
    tag: 'Admin: careers',
    summary: 'The status template filled in for this applicant, to change and send',
    description: "?status= picks the template; without it, the application's own status.",
    query: emailDraftQuery,
    ...hr,
  },
  {
    method: 'post',
    path: `${A}/careers/applications/:id/email`,
    tag: 'Admin: careers',
    summary: 'Send the applicant an email, as plain text',
    description:
      'Sent once, now, with reply-to the hiring email of the careers page. A {{word}} left in it is 400. 502 EMAIL_FAILED: not sent (the try is in the emails of the application).',
    body: applicationEmailSchema,
    ok: 201,
    ...hr,
  },
  {
    method: 'delete',
    path: `${A}/careers/applications/:id`,
    tag: 'Admin: careers',
    summary: 'Delete an application with its CV, answers, notes and history for good',
    ...hr,
  },
  {
    method: 'get',
    path: `${A}/careers/reviewers`,
    tag: 'Admin: careers',
    summary: 'Who an application can be given to: active HR users and super admins (id, name)',
    ...hr,
  },
  {
    method: 'get',
    path: `${A}/careers/email-templates`,
    tag: 'Admin: careers',
    summary: 'The seven status email texts, with the defaults',
    ...hr,
  },
  {
    method: 'put',
    path: `${A}/careers/email-templates/:status`,
    tag: 'Admin: careers',
    summary: 'Change the text of one status email',
    description:
      'Words: {{firstName}}, {{name}}, {{job}}, {{reference}}, {{site}}. Any other {{word}} is 400.',
    body: emailTemplateSchema,
    ...hr,
  },
];

// ───────── Building the OpenAPI document ─────────

type Json = Record<string, unknown>;

/** zod → JSON Schema, as the client sends it (before defaults and transforms) */
const schemaOf = (s: z.ZodType): Json =>
  z.toJSONSchema(s, { io: 'input', unrepresentable: 'any', target: 'openapi-3.0' }) as Json;

const openapiPath = (p: string) => p.replace(/:([A-Za-z]+)/g, '{$1}');

const PARAM_HINT: Record<string, string> = {
  id: 'The row id (uuid)',
  rid: 'The recipient id (uuid)',
  siteId: 'The website id (uuid)',
  slug: 'The slug',
  token: 'The unsubscribe token from the email link',
  key: 'The section name',
  section: 'Which card section',
};

function pathParams(p: string) {
  return [...p.matchAll(/:([A-Za-z]+)/g)].map(([, name]) => ({
    name,
    in: 'path',
    required: true,
    description: PARAM_HINT[name!] ?? undefined,
    schema: ['id', 'rid', 'siteId'].includes(name!) ? { type: 'string', format: 'uuid' } : { type: 'string' },
  }));
}

function queryParams(q: z.ZodType) {
  const js = schemaOf(q) as { properties?: Record<string, Json>; required?: string[] };
  return Object.entries(js.properties ?? {}).map(([name, schema]) => ({
    name,
    in: 'query',
    required: js.required?.includes(name) ?? false,
    schema,
  }));
}

const SECURITY: Record<Auth, Json[] | undefined> = {
  site: [{ siteKey: [] }],
  admin: [{ adminCookie: [] }, { bearer: [] }],
  none: [],
  webhook: [],
};

const ROLE_TEXT: Record<string, string> = {
  CONTENT_WRITER: 'Role: CONTENT_WRITER or SUPER_ADMIN.',
  LEAD_MANAGER: 'Role: LEAD_MANAGER or SUPER_ADMIN.',
  SUPER_ADMIN: 'Role: SUPER_ADMIN only.',
};

const MEDIA: Record<Produces, string> = {
  json: 'application/json',
  csv: 'text/csv',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  html: 'text/html',
  file: 'application/octet-stream',
};

function errors(r: DocRoute): Json {
  const e = (d: string) => ({
    description: d,
    content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
  });
  const out: Json = {};
  if (r.body || r.query || r.path.includes(':'))
    out['400'] = e('Wrong input: `error.details` says which field and why');
  if (r.auth === 'site') {
    out['401'] = e('No x-site-key header');
    out['403'] = e('Unknown or turned-off site key, or the origin is not allowed');
  }
  if (r.auth === 'admin') {
    out['401'] = e('Not logged in, or the session ended');
    if (r.role) out['403'] = e('Logged in, but this role may not do it');
  }
  if (r.path.includes(':')) out['404'] = e('Not found');
  return out;
}

export function buildOpenApi(serverUrl?: string) {
  const paths: Record<string, Record<string, Json>> = {};
  for (const r of DOC_ROUTES) {
    const media = MEDIA[r.produces ?? 'json'];
    const op: Json = {
      tags: [r.tag],
      summary: r.summary,
      description:
        [r.description, r.role ? ROLE_TEXT[r.role] : undefined].filter(Boolean).join('\n\n') || undefined,
      operationId: `${r.method}${r.path.replace(/[^A-Za-z0-9]+(.)?/g, (_, ch: string | undefined) => (ch ?? '').toUpperCase())}`,
      security: SECURITY[r.auth],
      parameters: [...pathParams(r.path), ...(r.query ? queryParams(r.query) : [])],
      responses: {
        [String(r.ok ?? 200)]: {
          description:
            r.produces && r.produces !== 'json'
              ? `A ${r.produces.toUpperCase()} file or page`
              : 'OK: `{ success: true, data }`',
          content: {
            [media]: media === 'application/json' ? { schema: { $ref: '#/components/schemas/Ok' } } : {},
          },
        },
        ...errors(r),
      },
    };
    if (r.body)
      op.requestBody = { required: true, content: { 'application/json': { schema: schemaOf(r.body) } } };
    (paths[openapiPath(r.path)] ??= {})[r.method] = op;
  }

  return {
    openapi: '3.0.3',
    info: {
      title: 'Exprovia Core API',
      version: '1.0.0',
      description: [
        'One backend for every Exprovia website and the admin dashboard.',
        '',
        '**Websites** call `/api/v1/public/*` with their site key in the `x-site-key` header (Authorize → siteKey).',
        '**Dashboard** calls `/api/v1/admin/*` after login. To try them here: run `POST /api/v1/admin/auth/login`; the cookie it sets is used for the next calls.',
        '',
        'Every answer is `{ success: true, data, meta? }` or `{ success: false, error: { code, message, details? }, requestId }`.',
        'Request bodies and query strings below are generated from the server’s own validators, so they are always current.',
      ].join('\n'),
    },
    servers: serverUrl ? [{ url: serverUrl }] : [],
    tags: [...new Set(DOC_ROUTES.map((r) => r.tag))].map((name) => ({ name })),
    paths,
    components: {
      securitySchemes: {
        siteKey: {
          type: 'apiKey',
          in: 'header',
          name: 'x-site-key',
          description: 'The website’s key (Dashboard → Websites)',
        },
        adminCookie: {
          type: 'apiKey',
          in: 'cookie',
          name: 'exp_admin',
          description: 'Set by POST /api/v1/admin/auth/login',
        },
        bearer: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'The same JWT as the cookie, for scripts and tests',
        },
      },
      schemas: {
        Ok: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: true },
            data: {},
            meta: {
              type: 'object',
              description: 'Only on paged lists',
              properties: {
                page: { type: 'integer' },
                limit: { type: 'integer' },
                total: { type: 'integer' },
                totalPages: { type: 'integer' },
              },
            },
          },
        },
        Error: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: false },
            error: {
              type: 'object',
              properties: {
                code: { type: 'string', example: 'VALIDATION_ERROR' },
                message: { type: 'string' },
                details: {},
              },
            },
            requestId: { type: 'string' },
          },
        },
      },
    },
  };
}
