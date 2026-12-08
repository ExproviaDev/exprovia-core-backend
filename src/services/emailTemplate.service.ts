import type { EmailTemplate } from '../db/schema';
import { escapeHtml } from '../lib/html';

/** The words a template may use; {{firstName}} becomes "Mina" for Mina Rahman */
export const PLACEHOLDERS = ['firstName', 'name', 'company', 'site'] as const;
export const PLACEHOLDER_RE = /\{\{\s*([a-zA-Z]+)\s*\}\}/g;

export type MailFields = Pick<
  EmailTemplate,
  'subject' | 'preheader' | 'heading' | 'body' | 'ctaLabel' | 'ctaHref' | 'footerAddress'
>;
export type MailPerson = { fullName: string; company: string | null; siteName: string };

/** A made-up person for the preview and the test email */
export const SAMPLE_PERSON: MailPerson = {
  fullName: 'Alex Morgan',
  company: 'Acme Ltd',
  siteName: 'Exprovia',
};

const BRAND = '#4f46e5';

function values(p: MailPerson): Record<(typeof PLACEHOLDERS)[number], string> {
  const name = p.fullName.trim();
  return { firstName: name.split(/\s+/)[0] || 'there', name, company: p.company ?? '', site: p.siteName };
}

/** Fill {{…}}. html: the values are escaped (the template text is escaped by the caller first). */
function fill(text: string, v: Record<string, string>) {
  return text.replace(PLACEHOLDER_RE, (_m, key: string) => v[key] ?? '');
}

const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();

/** Paragraphs split by an empty line; a single line break stays a line break */
const paragraphs = (body: string) =>
  body
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

/**
 * One email for one person. Everything the team typed is escaped before it goes in the HTML,
 * so a template can never add a script or a hidden link.
 */
export function renderEmail(t: MailFields, person: MailPerson, unsubscribeUrl: string) {
  const v = values(person);
  const vHtml = Object.fromEntries(Object.entries(v).map(([k, s]) => [k, escapeHtml(s)]));
  const h = (s: string) => fill(escapeHtml(s), vHtml);
  const plain = (s: string) => fill(s, v);

  const subject = oneLine(plain(t.subject));
  const preheader = t.preheader ? oneLine(plain(t.preheader)) : '';
  const paras = paragraphs(t.body);
  const cta = t.ctaLabel && t.ctaHref ? { label: t.ctaLabel, href: t.ctaHref } : null;
  const unsub = escapeHtml(unsubscribeUrl);

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f4f7;">
<span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f7;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;font-family:Arial,Helvetica,sans-serif;color:#1d1b2e;">
<tr><td style="height:6px;background:${BRAND};border-radius:16px 16px 0 0;"></td></tr>
<tr><td style="padding:32px 32px 8px;">
<h1 style="margin:0 0 16px;font-size:24px;line-height:1.3;">${h(t.heading)}</h1>
${paras.map((p) => `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:#3d3a52;">${h(p).replace(/\n/g, '<br>')}</p>`).join('\n')}
</td></tr>
${
  cta
    ? `<tr><td style="padding:8px 32px 32px;">
<a href="${escapeHtml(cta.href)}" style="display:inline-block;padding:12px 24px;background:${BRAND};color:#ffffff;text-decoration:none;border-radius:10px;font-weight:bold;font-size:15px;">${h(cta.label)}</a>
</td></tr>`
    : ''
}
<tr><td style="padding:20px 32px 28px;border-top:1px solid #ececf2;font-size:12px;line-height:1.6;color:#8a879c;">
${h(t.footerAddress).replace(/\n/g, '<br>')}<br>
You get this email because you asked ${h('{{site}}')} to keep in touch.
<a href="${unsub}" style="color:#8a879c;">Unsubscribe</a>
</td></tr>
</table>
</td></tr></table>
</body></html>`;

  const text = [
    plain(t.heading),
    ...paras.map(plain),
    cta ? `${plain(cta.label)}: ${cta.href}` : '',
    '--',
    plain(t.footerAddress),
    `Unsubscribe: ${unsubscribeUrl}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  return { subject, html, text };
}

/** The headers that give Gmail and others their own "Unsubscribe" button (RFC 8058) */
export const unsubscribeHeaders = (url: string) => ({
  'List-Unsubscribe': `<${url}>`,
  'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
});
