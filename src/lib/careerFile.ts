import type { CAREER_MAIL_MIMES } from '../db/schema/careerApplications';
import { CAREER_CV_MIMES } from '../db/schema/careerApplications';

/*
 * What a CV file really is, from its first bytes: never from its name or the type the browser sent.
 *   PDF  = %PDF-
 *   DOC  = OLE2 (D0 CF 11 E0 A1 B1 1A E1)
 *   DOCX = a zip with [Content_Types].xml and word/document.xml, and no vbaProject.bin (macros)
 * Anything else (an exe named .pdf, a picture, a plain zip, a docm) is refused.
 */

export type CvType = keyof typeof CAREER_CV_MIMES;

const PDF = Buffer.from('%PDF-');
const OLE2 = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPG = Buffer.from([0xff, 0xd8, 0xff]);

export type MailFileType = keyof typeof CAREER_MAIL_MIMES;

/** What HR may attach to an email: a PDF or a picture, by its bytes. null = anything else */
export function mailFileType(bytes: Buffer): MailFileType | null {
  const starts = (sig: Buffer) => bytes.subarray(0, sig.length).equals(sig);
  return starts(PDF) ? 'pdf' : starts(PNG) ? 'png' : starts(JPG) ? 'jpg' : null;
}

export type CvCheck = { ok: true; type: CvType; mime: string } | { ok: false; reason: string };

export function checkCv(bytes: Buffer): CvCheck {
  const starts = (sig: Buffer) => bytes.length >= sig.length && bytes.subarray(0, sig.length).equals(sig);
  if (starts(PDF)) return { ok: true, type: 'pdf', mime: CAREER_CV_MIMES.pdf };
  if (starts(OLE2)) return { ok: true, type: 'doc', mime: CAREER_CV_MIMES.doc };
  if (starts(ZIP)) {
    const names = zipEntryNames(bytes);
    if (!names) return { ok: false, reason: 'The file is damaged' };
    const lower = names.map((n) => n.toLowerCase());
    if (lower.some((n) => n.endsWith('vbaproject.bin')))
      return { ok: false, reason: 'Word files with macros are not accepted' };
    if (lower.includes('[content_types].xml') && lower.includes('word/document.xml'))
      return { ok: true, type: 'docx', mime: CAREER_CV_MIMES.docx };
    return { ok: false, reason: 'Upload a PDF or Word file' };
  }
  return { ok: false, reason: 'Upload a PDF or Word file' };
}

/**
 * The file names inside a zip, read from its central directory (nothing is unpacked). null when the zip
 * is damaged or too odd to trust.
 */
export function zipEntryNames(buf: Buffer): string[] | null {
  // End of central directory: 22 bytes plus a comment of up to 65535, at the very end
  const min = Math.max(0, buf.length - 22 - 0xffff);
  let eocd = -1;
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = buf.readUInt16LE(eocd + 10);
  let at = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || at === 0xffffffff) return null; // zip64: a CV never needs it
  const names: string[] = [];
  for (let n = 0; n < count; n++) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) return null;
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const commentLen = buf.readUInt16LE(at + 32);
    if (at + 46 + nameLen > buf.length) return null;
    names.push(buf.toString('utf8', at + 46, at + 46 + nameLen));
    at += 46 + nameLen + extraLen + commentLen;
  }
  return names;
}

/**
 * The file name a person gave, kept only for the download and the email: no path, no control or odd characters, short,
 * and ending in the extension its bytes showed.
 */
export function cleanFileName(name: string, type: CvType | MailFileType, fallback: string): string {
  const base = (name.split(/[\\/]/).pop() ?? '')
    .replace(/\.[^.]*$/, '')
    .normalize('NFKC')
    .replace(/[^\p{L}\p{M}\p{N} ._()-]+/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return `${base || fallback}.${type}`;
}
export const cleanCvName = (name: string, type: CvType) => cleanFileName(name, type, 'cv');
