import { serve } from '@hono/node-server';
import { app } from './app';
import { queryClient } from './config/db';
import { env } from './config/env';
import { CampaignSender } from './services/campaignSender.service';
import { closeExpired, sweepOrphanCvs } from './services/careerMaintenance.service';
import { CareerMailer } from './services/careerMailer.service';
import { LeadDispatcher } from './services/leadDispatcher.service';

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`🚀 Exprovia API running on http://localhost:${info.port} (${env.NODE_ENV})`);
});

// Finish the leads that are half done (email not sent, CRM still PENDING): 5 s after start for
// what a restart left behind, then every 15 minutes, so a Resend outage does not wait for a deploy.
// Leads already running are not sent twice (LeadDispatcher.process waits for the running job).
const retryLeads = () => {
  LeadDispatcher.recoverPending().catch((e) => console.error('[lead] recover failed', e));
  // careers emails of the last day that did not go out, on the same beat
  CareerMailer.recoverPending().catch((e) => console.error('[careers] email recover failed', e));
};
setTimeout(retryLeads, 5000).unref();
setInterval(retryLeads, 15 * 60_000).unref();

// Careers: a job past its closing day becomes closed (it already takes no applications: the board and
// the apply route check the day themselves), 5 s after start and every 15 minutes
const closeJobs = () => {
  closeExpired().catch((e) => console.error('[careers] close expired failed', e));
};
setTimeout(closeJobs, 5000).unref();
setInterval(closeJobs, 15 * 60_000).unref();
// CV files no application owns (the server stopped while saving one) are removed once a day, the first
// time a minute after start. Applications are never deleted by themselves.
const careersCleanUp = () => {
  sweepOrphanCvs().catch((e) => console.error('[careers] clean-up failed', e));
};
setTimeout(careersCleanUp, 60_000).unref();
setInterval(careersCleanUp, 24 * 3600_000).unref();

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
