import { db } from '../config/db';
import {
  CAREER_APPLICATION_STATUSES,
  careerEmailTemplates,
  users,
  type CareerApplicationStatus,
} from '../db/schema';
import { eq } from 'drizzle-orm';
import { escapeHtml } from '../lib/html';

/*
 * The emails HR sends by hand from the inbox: one starting text per status. HR may change the texts
 * (career_email_templates); a status HR never changed uses the default here. A status change never
 * sends an email by itself.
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
  status: CareerApplicationStatus;
  /** HR changed it (false = the default text) */
  customized: boolean;
  defaults: MailText;
  updatedAt: Date | null;
  updatedBy: string | null;
};

/** All seven, in the order of the statuses */
export async function careerTemplates(): Promise<CareerTemplate[]> {
  const rows = await db
    .select({ t: careerEmailTemplates, by: users.name })
    .from(careerEmailTemplates)
    .leftJoin(users, eq(users.id, careerEmailTemplates.updatedBy));
  return CAREER_APPLICATION_STATUSES.map((status) => {
    const row = rows.find((r) => r.t.status === status);
    return {
      status,
      subject: row?.t.subject ?? DEFAULTS[status].subject,
      body: row?.t.body ?? DEFAULTS[status].body,
      customized: !!row,
      defaults: DEFAULTS[status],
      updatedAt: row?.t.updatedAt ?? null,
      updatedBy: row?.by ?? null,
    };
  });
}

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

/** What HR typed → HTML: everything escaped, an empty line starts a paragraph, a line break stays one */
export const mailHtml = (body: string) =>
  body
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((para) => para.trim())
    .filter(Boolean)
    .map((para) => `<p>${escapeHtml(para).replace(/\n/g, '<br>')}</p>`)
    .join('');
