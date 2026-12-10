import { Hono } from 'hono';
import { sql } from 'drizzle-orm';
import { requestId } from 'hono/request-id';
import { logger } from 'hono/logger';
import { maskSecrets } from './lib/logLine';
import { secureHeaders } from 'hono/secure-headers';
import { swaggerUI } from '@hono/swagger-ui';
import { db } from './config/db';
import { env } from './config/env';
import { errorHandler } from './lib/errorHandler';
import { buildOpenApi } from './docs/openapi';
import adminRoutes from './routes/admin';
import publicRoutes from './routes/public';
import unsubscribeRoute from './routes/email/unsubscribe.route';
import resendWebhookRoute from './routes/email/resendWebhook.route';
import type { AppEnv } from './types';

export const app = new Hono<AppEnv>();

app.use('*', requestId());
if (!env.isTest)
  app.use(
    '*',
    logger((line, ...rest) => console.log(maskSecrets(line), ...rest)),
  );
app.use('*', secureHeaders());

app.get('/health', async (c) => {
  await db.execute(sql`select 1`);
  return c.json({ success: true, data: { status: 'ok', time: new Date().toISOString() } });
});

app.route('/api/v1/admin', adminRoutes);
app.route('/api/v1/public', publicRoutes);
// no site key: people open these from an email
app.route('/api/v1/email/unsubscribe', unsubscribeRoute);
app.route('/api/v1/email/resend-webhook', resendWebhookRoute);

// API docs for the website and dashboard developers (off in production unless API_DOCS=true)
if (env.API_DOCS) {
  const spec = buildOpenApi();
  app.get('/api/docs/openapi.json', (c) => c.json(spec));
  app.get(
    '/api/docs',
    swaggerUI({ url: '/api/docs/openapi.json', persistAuthorization: true, title: 'Exprovia Core API' }),
  );
}

app.notFound((c) =>
  c.json(
    {
      success: false,
      error: { code: 'NOT_FOUND', message: 'Route not found' },
      requestId: c.get('requestId'),
    },
    404,
  ),
);
app.onError(errorHandler);
