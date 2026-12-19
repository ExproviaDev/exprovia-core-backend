import { db } from '../config/db';
import {
  CAREER_APPLICATION_STATUSES,
  careerEmailTemplates,
  users,
  type CareerApplicationStatus,
} from '../db/schema';
import { eq, sql } from 'drizzle-orm';
import { escapeHtml } from '../lib/html';

/*
 * The emails HR sends by hand from the inbox: one starting text per status, and the templates HR makes
 * (career_email_templates has both). A status text HR never changed uses the default here. A status
 * change never sends an email by itself.
 */

/** The words a template may use */
export const CAREER_PLACEHOLDERS = ['firstName', 'name', 'job', 'reference', 'site'] as const;
export const CAREER_PLACEHOLDER_RE = /\{\{\s*([a-zA-Z]+)\s*\}\}/g;

type MailText = { subject: string; body: string };

const DEFAULTS: Record<CareerApplicationStatus, MailText> = {
  new: {
    subject: 'Your application to {{site}} ({{reference}})',
    body: 'Hi {{firstName}},\n\nThank you for your application for {{job}}. We have received it and will be in touch.\n\nBest regards,\nThe {{site}} team',
  },
  reviewing: {
    subject: 'We are reviewing your application ({{reference}})',
    body: 'Hi {{firstName}},\n\nThank you for your interest in {{job}}. We are reviewing your application now and will write to you about the next step.\n\nBest regards,\nThe {{site}} team',
  },
  interview: {
    subject: 'Interview for {{job}} ({{reference}})',
    body: 'Hi {{firstName}},\n\nWe enjoyed reading your application for {{job}} and would like to talk with you.\n\nPlease reply with a few times that suit you this week or next, and your time zone.\n\nBest regards,\nThe {{site}} team',
  },
  offer: {
    subject: 'An offer from {{site}}: {{job}} ({{reference}})',
    body: 'Hi {{firstName}},\n\nWe would like to offer you {{job}} at {{site}}. We will send you the details, and we are happy to answer any questions before you decide.\n\nBest regards,\nThe {{site}} team',
  },
  hired: {
    subject: 'Welcome to {{site}} ({{reference}})',
    body: 'Hi {{firstName}},\n\nWelcome to the team! We are glad you are joining us for {{job}}. We will write soon about your first day.\n\nBest regards,\nThe {{site}} team',
  },
  rejected: {
    subject: 'Your application to {{site}} ({{reference}})',
    body: 'Hi {{firstName}},\n\nThank you for your time and interest in {{job}}. We have decided not to go forward with your application this time.\n\nWe wish you all the best, and you are welcome to apply again for another role.\n\nBest regards,\nThe {{site}} team',
  },
  withdrawn: {
    subject: 'Your application is withdrawn ({{reference}})',
    body: 'Hi {{firstName}},\n\nWe have withdrawn your application for {{job}}, as you asked. Thank you for letting us know.\n\nBest regards,\nThe {{site}} team',
  },
};

export type CareerTemplate = MailText & {
  /** what the API calls it: the status, or the id of a template HR made */
  key: string;
  name: string;
  /** null: a template HR made */
  status: CareerApplicationStatus | null;
  /** a status email HR changed (false = the default text) */
  customized: boolean;
  /** null: a template HR made has nothing to go back to */
  defaults: MailText | null;
  updatedAt: Date | null;
  updatedBy: string | null;
};

const statusName = (s: CareerApplicationStatus) => s[0]!.toUpperCase() + s.slice(1);
/** A template HR makes may not be called like a status email: the two would look the same in the list */
export const isStatusName = (name: string) =>
  (CAREER_APPLICATION_STATUSES as readonly string[]).includes(name.toLowerCase());

/** The seven status emails in the order of the statuses, then the ones HR made, by name */
export async function careerTemplates(): Promise<CareerTemplate[]> {
  const rows = await db
    .select({ t: careerEmailTemplates, by: users.name })
    .from(careerEmailTemplates)
    .leftJoin(users, eq(users.id, careerEmailTemplates.updatedBy))
    .orderBy(sql`lower(${careerEmailTemplates.name})`);
  const ofStatus = CAREER_APPLICATION_STATUSES.map((status) => {
    const row = rows.find((r) => r.t.status === status);
    return {
      key: status,
      name: statusName(status),
      status,
      subject: row?.t.subject ?? DEFAULTS[status].subject,
      body: row?.t.body ?? DEFAULTS[status].body,
      customized: !!row,
      defaults: DEFAULTS[status],
      updatedAt: row?.t.updatedAt ?? null,
      updatedBy: row?.by ?? null,
    };
  });
  const made = rows
    .filter((r) => r.t.name !== null)
    .map(({ t, by }) => ({
      key: t.id,
      name: t.name!,
      status: null,
      subject: t.subject,
      body: t.body,
      customized: false,
      defaults: null,
      updatedAt: t.updatedAt,
      updatedBy: by,
    }));
  return [...ofStatus, ...made];
}

/** One template by its key; undefined when HR deleted it meanwhile */
export const careerTemplate = async (key: string) => (await careerTemplates()).find((t) => t.key === key);

export type MailApplicant = {
  fullName: string;
  jobTitleAtApply: string | null;
  reference: string;
  siteName: string;
};

/** The template with this applicant's words in it: plain text HR reads, and changes, before sending */
export function fillTemplate(t: MailText, a: MailApplicant): MailText {
  const name = a.fullName.trim();
  const words: Record<(typeof CAREER_PLACEHOLDERS)[number], string> = {
    name,
    firstName: name.split(/\s+/)[0] || 'there',
    job: a.jobTitleAtApply ? `the ${a.jobTitleAtApply} role` : 'a role with us',
    reference: a.reference,
    site: a.siteName,
  };
  const fill = (s: string) =>
    s.replace(CAREER_PLACEHOLDER_RE, (all, key: string) => words[key as keyof typeof words] ?? all);
  return { subject: fill(t.subject).replace(/\s+/g, ' ').trim(), body: fill(t.body) };
}

/** Escaped, with the http(s) addresses as links (a meeting link, a form). No other HTML gets in */
const linked = (line: string) =>
  line
    .split(/(https?:\/\/[^\s<>"']+)/)
    .map((part, i) => {
      if (i % 2 === 0) return escapeHtml(part);
      const url = part.replace(/[.,;:!?)\]]+$/, ''); // the full stop after a link is not part of it
      const href = escapeHtml(url);
      return `<a href="${href}" style="color:#1d4ed8">${href}</a>${escapeHtml(part.slice(url.length))}`;
    })
    .join('');

/** What HR typed → paragraphs: an empty line starts a new one, a line break stays one */
const paragraphs = (body: string) =>
  body
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((para) => para.trim())
    .filter(Boolean)
    .map((para) => `<p style="margin:0 0 16px">${linked(para).replace(/\n/g, '<br>')}</p>`)
    .join('');

/**
 * The email as the applicant sees it: the website's name on top, the text, the reference at the bottom.
 * Tables and inline styles, because mail programs (Outlook, Gmail) read little else. No pictures, so
 * nothing is blocked. The preview in the dashboard is this same HTML.
 */
export function mailHtml(body: string, a: Pick<MailApplicant, 'siteName' | 'reference'>) {
  const font = "font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  return [
    '<!doctype html><html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1"></head>',
    '<body style="margin:0;padding:0;background:#f3f4f6">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6">',
    '<tr><td align="center" style="padding:24px 12px">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px">',
    `<tr><td style="padding:20px 28px;border-bottom:1px solid #e5e7eb;${font};font-size:18px;font-weight:700;color:#111827">${escapeHtml(a.siteName)}</td></tr>`,
    `<tr><td style="padding:28px 28px 12px;${font};font-size:15px;line-height:1.6;color:#1f2937;word-break:break-word">${paragraphs(body)}</td></tr>`,
    `<tr><td style="padding:16px 28px 20px;border-top:1px solid #e5e7eb;${font};font-size:12px;color:#6b7280">Your reference: ${escapeHtml(a.reference)}</td></tr>`,
    '</table></td></tr></table></body></html>',
  ].join('');
}
