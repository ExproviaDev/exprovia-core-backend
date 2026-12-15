import { z } from 'zod';

/*
 * Cursor pagination for the public lists. A cursor is the sort key of the last item of a page (a JSON
 * array, base64url): the next page starts right after it, so a new item never shifts or repeats the
 * next page. The website only sends meta.nextCursor back; it never reads or builds one.
 */

export const encodeCursor = (key: (string | number)[]) =>
  Buffer.from(JSON.stringify(key), 'utf8').toString('base64url');

function decodeCursor(v: string): unknown[] | null {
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
