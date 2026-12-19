import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { env } from '../config/env';

/*
 * Where CVs are kept: files on the server's disk under CV_STORAGE_DIR (in production a Docker volume,
 * so a redeploy keeps them), and the files HR sends with an email beside them. The DB only has the key,
 * cv/<uuid>.<ext> or mail/<uuid>.<ext>. Files are never served straight from disk: HR downloads one
 * through the admin API, which checks the login first.
 *
 * Tests use the memory driver (setCvStorage), so they never write to a real folder.
 */

export interface CvStorage {
  put(key: string, bytes: Buffer): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  remove(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
  /** Every file there, with when it was written: for the clean-up of files no application owns */
  list(): Promise<{ key: string; writtenAt: Date }[]>;
}

// .part: a file whose writing was cut off by a crash (only list() and remove() ever meet one)
const FOLDERS = ['cv', 'mail'] as const;
const KEY_RE = /^(cv\/[0-9a-f-]{36}\.(pdf|doc|docx)|mail\/[0-9a-f-]{36}\.(pdf|png|jpg))(\.part)?$/;
/** Only our own keys reach the disk, so a key can never point outside the folder */
function safeKey(key: string) {
  if (!KEY_RE.test(key)) throw new Error(`Bad CV key: ${key}`);
  return key;
}

export function diskStorage(root: string): CvStorage {
  const base = resolve(root);
  const path = (key: string) => join(base, safeKey(key));
  return {
    async put(key, bytes) {
      const file = path(key);
      await mkdir(dirname(file), { recursive: true });
      // write, then rename: a crash never leaves half a CV under the real name
      const tmp = `${file}.part`;
      await writeFile(tmp, bytes, { mode: 0o600 });
      await rename(tmp, file);
    },
    async get(key) {
      try {
        return await readFile(path(key));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw e;
      }
    },
    async remove(key) {
      await rm(path(key), { force: true });
    },
    async exists(key) {
      try {
        await stat(path(key));
        return true;
      } catch {
        return false;
      }
    },
    async list() {
      const files: { key: string; writtenAt: Date }[] = [];
      for (const folder of FOLDERS) {
        let names: string[];
        try {
          names = await readdir(join(base, folder));
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue; // no file yet
          throw e;
        }
        for (const name of names) {
          const key = `${folder}/${name}`;
          if (!KEY_RE.test(key)) continue; // not ours: never touched
          const info = await stat(path(key)).catch(() => null); // removed meanwhile
          if (info) files.push({ key, writtenAt: info.mtime });
        }
      }
      return files;
    },
  };
}

export function memoryStorage(): CvStorage & { files: Map<string, Buffer>; written: Map<string, Date> } {
  const files = new Map<string, Buffer>();
  const written = new Map<string, Date>();
  return {
    files,
    written,
    async put(key, bytes) {
      files.set(safeKey(key), Buffer.from(bytes));
      written.set(key, new Date());
    },
    async get(key) {
      return files.get(key) ?? null;
    },
    async remove(key) {
      files.delete(key);
    },
    async exists(key) {
      return files.has(key);
    },
    async list() {
      return [...files.keys()].map((key) => ({ key, writtenAt: written.get(key) ?? new Date() }));
    },
  };
}

/** Not set in production: no storage, so applications are refused (503) rather than lose a CV */
function fromEnv(): CvStorage | null {
  if (env.CV_STORAGE_DIR) return diskStorage(env.CV_STORAGE_DIR);
  return env.isProd ? null : diskStorage('.data/cv');
}

let current: CvStorage | null | undefined;
export function cvStorage(): CvStorage | null {
  if (current === undefined) current = fromEnv();
  return current;
}
/** Tests: swap the driver (null = storage not set up) */
export function setCvStorage(s: CvStorage | null | undefined) {
  current = s;
}
