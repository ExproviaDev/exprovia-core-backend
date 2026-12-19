import { and, eq, gt, isNull, or } from 'drizzle-orm';
import { db } from '../config/db';
import { env } from '../config/env';
import { resend } from '../config/resend';
import { careerApplications, careerFormSettings, sites, type CareerApplication } from '../db/schema';
import { escapeHtml } from '../lib/html';

/*
 * The two emails of a new application, sent after the response (the applicant never waits for Resend):
 *   - the applicant: "we got it", with the reference. Reply-to = the form's hiring email
 *   - the team: name, job, reference and a link to the application in the dashboard. Never the CV
 * Each is sent once (candidate_notified_at / team_notified_at). One that failed is tried again by the
 * 15-minute loop in index.ts, for a day. Without a Resend key production leaves them unsent.
 */

const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();
const from = () => env.CAREERS_NOTIFY_FROM || env.LEAD_NOTIFY_FROM;
const p = (html: string) => `<p>${html}</p>`;

export function candidateEmail(a: CareerApplication, siteName: string) {
  const what = a.jobTitleAtApply ? `the ${a.jobTitleAtApply} role` : 'an open application';
  const first = a.fullName.trim().split(/\s+/)[0] ?? a.fullName;
  return {
    subject: oneLine(`We received your application (${a.reference})`),
    html: [
      p(`Hi ${escapeHtml(first)},`),
      p(
        `Thank you for applying to ${escapeHtml(siteName)} for ${escapeHtml(what)}. We have your application and CV.`,
      ),
      p(`Your reference is <strong>${escapeHtml(a.reference)}</strong>. Quote it if you write to us.`),
      p('We read every application and will be in touch.'),
    ].join(''),
  };
}

export function teamEmail(a: CareerApplication, siteName: string) {
  const job = a.jobTitleAtApply ?? 'Open application';
  const link = `${env.adminOrigins[0] ?? ''}/careers/applications?id=${a.id}`;
  const row = (label: string, value: string | null) =>
    p(`<strong>${escapeHtml(label)}:</strong> ${escapeHtml(value ?? '-')}`);
  return {
    subject: oneLine(`[Careers - ${siteName}] ${job}: ${a.fullName} (${a.reference})`),
    html: [
      row('Job', job),
      row('Name', a.fullName),
      row('Email', a.email),
      row('Phone', a.phone),
      row('Location', a.location),
      row('Reference', a.reference),
      p(`<a href="${escapeHtml(link)}">Open the application in the dashboard</a>`),
    ].join(''),
  };
}

type Sent = { ok: true; id: string | null } | { ok: false; error: string };

/** One email through Resend. Also used for the emails HR sends by hand, which need the reason of a failure */
export async function deliver(
  to: string[],
  subject: string,
  html: string,
  replyTo?: string | null,
): Promise<Sent> {
  if (!resend) {
    if (env.isProd) {
      console.error('[careers] RESEND_API_KEY is not set: email not sent');
      return { ok: false, error: 'Email is not set up on the server (RESEND_API_KEY)' };
    }
    console.info(`[dev-mail] to=${to.join(',')} subject="${subject}"`);
    return { ok: true, id: null };
  }
  const { data, error } = await resend.emails.send({
    from: from(),
    to,
    subject,
    html,
    ...(replyTo ? { replyTo } : {}),
  });
  if (error) {
    console.error('[careers] resend error', error);
    return { ok: false, error: error.message };
  }
  return { ok: true, id: data?.id ?? null };
}

const send = async (...args: Parameters<typeof deliver>) => (await deliver(...args)).ok;

const split = (s: string | null | undefined) =>
  (s ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

async function processOnce(id: string) {
  const [row] = await db
    .select({ a: careerApplications, siteName: sites.name, hiringEmail: careerFormSettings.hiringEmail })
    .from(careerApplications)
    .innerJoin(sites, eq(sites.id, careerApplications.siteId))
    .leftJoin(careerFormSettings, eq(careerFormSettings.siteId, careerApplications.siteId))
    .where(eq(careerApplications.id, id));
  if (!row) return;
  const { a, siteName, hiringEmail } = row;

  if (!a.candidateNotifiedAt) {
    const m = candidateEmail(a, siteName);
    if (await send([a.email], m.subject, m.html, hiringEmail))
      await db
        .update(careerApplications)
        .set({ candidateNotifiedAt: new Date() })
        .where(eq(careerApplications.id, id));
  }
  if (!a.teamNotifiedAt) {
    const to = hiringEmail ? [hiringEmail] : split(env.CAREERS_NOTIFY_TO);
    const m = teamEmail(a, siteName);
    // nobody to tell is not a failure to retry: the application is in the inbox either way
    const sent = to.length ? await send(to, m.subject, m.html, a.email) : true;
    if (sent)
      await db
        .update(careerApplications)
        .set({ teamNotifiedAt: new Date() })
        .where(eq(careerApplications.id, id));
  }
}

// One application's emails at a time: a retry while they run waits instead of sending twice
const inFlight = new Map<string, Promise<void>>();

export const CareerMailer = {
  dispatch(id: string) {
    setTimeout(() => {
      CareerMailer.process(id).catch((e) => console.error('[careers] email failed', id, e));
    }, 0);
  },

  process(id: string): Promise<void> {
    const running = inFlight.get(id);
    if (running) return running;
    const job = processOnce(id).finally(() => inFlight.delete(id));
    inFlight.set(id, job);
    return job;
  },

  /** The emails of the last day that did not go out (Resend down, server restarted) */
  async recoverPending() {
    const rows = await db
      .select({ id: careerApplications.id })
      .from(careerApplications)
      .where(
        and(
          gt(careerApplications.createdAt, new Date(Date.now() - 24 * 3600 * 1000)),
          or(isNull(careerApplications.candidateNotifiedAt), isNull(careerApplications.teamNotifiedAt)),
        ),
      )
      .limit(200);
    for (const r of rows)
      await CareerMailer.process(r.id).catch((e) => console.error('[careers] recover', r.id, e));
    return rows.length;
  },
};
