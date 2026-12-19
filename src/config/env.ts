import { z } from 'zod';

const bool = z
  .enum(['true', 'false'])
  .default('false')
  .transform((v) => v === 'true');

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4000),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_HOURS: z.coerce.number().int().min(1).default(8),
  ADMIN_CORS_ORIGIN: z.string().default('http://localhost:3001'), // comma separated
  TRUST_PROXY: bool,
  RESEND_API_KEY: z.string().optional(),
  LEAD_NOTIFY_FROM: z.string().default('Exprovia Leads <leads@exprovia.com>'),
  LEAD_NOTIFY_TO: z.string().default('sales@exprovia.com'), // comma separated
  CRM_WEBHOOK_URL: z.string().optional(),
  // where this API is reachable from the internet: unsubscribe links point here
  PUBLIC_API_URL: z.string().url().optional(),
  // promotional email: sending stays off until RESEND_API_KEY and MARKETING_FROM are both set
  MARKETING_FROM: z.string().optional(),
  MARKETING_REPLY_TO: z.string().optional(),
  // Resend → Webhooks: without it, delivered / bounced / complained are not recorded
  RESEND_WEBHOOK_SECRET: z.string().optional(),
  // Careers: where CVs are kept on the server's disk (a Docker volume in production). Not set: dev and
  // test use .data/cv; production refuses applications (503) rather than lose a CV
  CV_STORAGE_DIR: z.string().optional(),
  // ClamAV (clamd) scans every CV before it is kept. Not set: production refuses applications (503);
  // dev and test skip the scan
  CLAMAV_HOST: z.string().optional(),
  CLAMAV_PORT: z.coerce.number().int().default(3310),
  // careers emails: from (a Resend-verified domain; not set: LEAD_NOTIFY_FROM), and who hears about a
  // new application when the site's application form has no hiring email (comma separated)
  CAREERS_NOTIFY_FROM: z.string().optional(),
  CAREERS_NOTIFY_TO: z.string().optional(),
  // Swagger docs at /api/docs. Not set: on in dev and test, off in production (it lists every admin route)
  API_DOCS: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
});

const parsed = EnvSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('❌ Invalid environment variables:');
  for (const issue of parsed.error.issues) {
    console.error(`   - ${issue.path.map(String).join('.')}: ${issue.message}`);
  }
  process.exit(1);
}

export const env = {
  ...parsed.data,
  isProd: parsed.data.NODE_ENV === 'production',
  isTest: parsed.data.NODE_ENV === 'test',
  API_DOCS: parsed.data.API_DOCS ?? parsed.data.NODE_ENV !== 'production',
  publicApiUrl: (parsed.data.PUBLIC_API_URL ?? `http://localhost:${parsed.data.PORT}`).replace(/\/+$/, ''),
  adminOrigins: parsed.data.ADMIN_CORS_ORIGIN.split(',')
    .map((s) => s.trim())
    .filter(Boolean),
};
