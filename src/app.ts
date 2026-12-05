import { Hono } from 'hono';
import { sql } from 'drizzle-orm';
import { requestId } from 'hono/request-id';
import { logger } from 'hono/logger';
import { secureHeaders } from 'hono/secure-headers';
import { db } from './config/db';
import { env } from './config/env';
import { errorHandler } from './lib/errorHandler';
import adminRoutes from './routes/admin';
import publicRoutes from './routes/public';
import unsubscribeRoute from './routes/email/unsubscribe.route';
import resendWebhookRoute from './routes/email/resendWebhook.route';
import type { AppEnv } from './types';

export const app = new Hono<AppEnv>();

app.use('*', requestId());
if (!env.isTest) app.use('*', logger());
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
