import { serve } from '@hono/node-server';
import { app } from './app';
import { queryClient } from './config/db';
import { env } from './config/env';
import { CampaignSender } from './services/campaignSender.service';
import { LeadDispatcher } from './services/leadDispatcher.service';

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`🚀 Exprovia API running on http://localhost:${info.port} (${env.NODE_ENV})`);
});

// Finish the leads that are half done (email not sent, CRM still PENDING): 5 s after start for
// what a restart left behind, then every 15 minutes, so a Resend outage does not wait for a deploy.
// Leads already running are not sent twice (LeadDispatcher.process waits for the running job).
const retryLeads = () =>
  LeadDispatcher.recoverPending().catch((e) => console.error('[lead] recover failed', e));
setTimeout(retryLeads, 5000).unref();
setInterval(retryLeads, 15 * 60_000).unref();

// A campaign that was sending when the server stopped stays SENDING with QUEUED recipients
setTimeout(() => {
  CampaignSender.resumeStuck().catch((e) => console.error('[campaign] resume failed', e));
}, 5000).unref();

// Ctrl+C or "docker stop": stop taking new requests, finish open ones, close the DB pool, exit.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    console.log(`${signal} received, shutting down`);
    server.close(() => {
      void queryClient.end({ timeout: 5 }).finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref(); // never hang forever
  });
}
