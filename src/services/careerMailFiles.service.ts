import { randomUUID } from 'node:crypto';
import { CAREER_MAIL_FILES, CAREER_MAIL_MIMES } from '../db/schema';
import { cleanFileName, mailFileType } from '../lib/careerFile';
import { AppError } from '../lib/errors';
import { cvStorage } from './cvStorage.service';
import { ScanUnavailableError, virusScanner } from './virusScan.service';

/*
 * The files HR attaches to an email (an offer letter, a picture). Checked like a CV: the bytes decide the
 * type, ClamAV scans each, and they are kept beside the CVs, so the history shows what was sent.
 */

export type MailFile = { name: string; mime: string; size: number; storageKey: string; bytes: Buffer };

const invalid = (status: 400 | 413 | 415, message: string) =>
  new AppError(status, 'INVALID_FILE', message, [{ path: 'files', message }]);
const unavailable = () =>
  new AppError(
    503,
    'SERVICE_UNAVAILABLE',
    'Files cannot be attached right now: file storage or the virus scan on the server is not working',
  );

/** Checks every file before writing any of them. The caller removes them again when nothing was sent */
export async function keepMailFiles(files: File[]): Promise<MailFile[]> {
  if (!files.length) return [];
  if (files.length > CAREER_MAIL_FILES.maxFiles)
    throw invalid(400, `Attach at most ${CAREER_MAIL_FILES.maxFiles} files`);
  if (files.reduce((n, f) => n + f.size, 0) > CAREER_MAIL_FILES.maxTotalBytes)
    throw invalid(413, 'The files are larger than 8 MB together');

  const checked: MailFile[] = [];
  for (const f of files) {
    const bytes = Buffer.from(await f.arrayBuffer());
    const type = mailFileType(bytes);
    if (!type) throw invalid(415, `${f.name.slice(0, 100)}: attach a PDF, PNG or JPG`);
    checked.push({
      name: cleanFileName(f.name, type, 'attachment'),
      mime: CAREER_MAIL_MIMES[type],
      size: bytes.length,
      storageKey: `mail/${randomUUID()}.${type}`,
      bytes,
    });
  }

  const storage = cvStorage();
  const scanner = virusScanner();
  if (!storage || !scanner) throw unavailable();
  for (const f of checked) {
    const scan = await scanner.scan(f.bytes).catch((e: unknown) => {
      if (!(e instanceof ScanUnavailableError)) throw e;
      console.error('[careers] virus scan failed:', e.message);
      throw unavailable();
    });
    if (!scan.clean) {
      console.warn('[careers] email file refused by the virus scan:', scan.virus);
      throw invalid(415, `${f.name} did not pass the virus check`);
    }
  }
  try {
    for (const f of checked) await storage.put(f.storageKey, f.bytes);
  } catch (e) {
    console.error('[careers] email file not written', e);
    await dropMailFiles(checked);
    throw unavailable();
  }
  return checked;
}

/** Nothing was sent: the files go too. One that stays is removed by the daily clean-up */
export async function dropMailFiles(files: MailFile[]) {
  for (const f of files)
    await cvStorage()
      ?.remove(f.storageKey)
      .catch((e) => console.error('[careers] email file not removed', f.storageKey, e));
}
