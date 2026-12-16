import { z } from 'zod';

/*
 * Cursor pagination for the public lists. A cursor is the sort key of the last item of a page (a JSON
 * array, base64url): the next page starts right after it, so a new item never shifts or repeats the
 * next page. The website only sends meta.nextCursor back; it never reads or builds one.
 */

export const encodeCursor = (key: (string | number)[]) =>
  Buffer.from(JSON.stringify(key), 'utf8').toString('base64url');

export function decodeCursor(v: string): unknown[] | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(v, 'base64url').toString('utf8'));
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** ?cursor=: decoded and checked by `read` (null = not one of ours); a bad one is 400 on "cursor" */
export const cursorParam = <T>(read: (parts: unknown[]) => T | null) =>
  z
    .string()
    .max(2000)
    .transform((v, ctx) => {
      const parts = decodeCursor(v);
      const key = parts ? read(parts) : null;
      if (key) return key;
      ctx.addIssue({ code: 'custom', message: 'Not a valid cursor: send meta.nextCursor of the last page' });
      return z.NEVER;
    });

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TIMESTAMP_RE =
  /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(?:([+-])(\d{2})(?::?(\d{2}))?|Z)?$/;

/**
 * A timestamp as Postgres prints it (2026-12-15 10:00:00.123456+06) that really exists. 2031-13-45 or
 * 25:00 has the right shape but Postgres would refuse it, a 500 instead of a 400.
 */
export function isRealTimestamp(v: string) {
  const p = TIMESTAMP_RE.exec(v);
  if (!p) return false;
  const [, y, mo, d, h, mi, s, , oh, om] = p.map(Number);
  const day = new Date(Date.UTC(y!, mo! - 1, d!));
  const dayOk = day.getUTCFullYear() === y && day.getUTCMonth() === mo! - 1 && day.getUTCDate() === d;
  const offsetOk = (Number.isNaN(oh) || oh! <= 15) && (Number.isNaN(om) || om! < 60);
  return dayOk && h! < 24 && mi! < 60 && s! < 60 && offsetOk;
}
