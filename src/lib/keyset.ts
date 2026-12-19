import { and, asc, desc, or, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { AppError } from './errors';
import { decodeCursor, encodeCursor, isRealTimestamp, UUID_RE } from './cursor';

/*
 * Cursor pagination for the admin lists: Previous and Next, 20 rows a page by default.
 *
 * A list is sorted by a few keys, the last one unique (the id). A cursor holds the keys of the first or
 * last row of a page, plus which way to go ('n' = the rows after it, 'p' = the rows before it) and which
 * list and sort it belongs to. The next page starts right after that row, so it reads only the rows it
 * shows, however deep the page, and a row added meanwhile never shifts or repeats a page.
 * The dashboard only sends back meta.nextCursor or meta.prevCursor; it never builds one.
 */

export type KeyKind = 'text' | 'int' | 'timestamptz' | 'timestamp' | 'date' | 'uuid';
export type KeyPart = { expr: SQL | AnyColumn; dir: 'asc' | 'desc'; kind: KeyKind };
export type KeysetSpec = {
  /** which list and sort this is (e.g. "services:title:asc"): a cursor of another one is 400 */
  sig: string;
  /** the sort keys in order; the last one must be unique (the id) */
  keys: KeyPart[];
};

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
export const isRealDate = (v: string) => {
  const p = DATE_RE.exec(v);
  if (!p) return false;
  const [, y, m, d] = p.map(Number);
  const day = new Date(Date.UTC(y!, m! - 1, d!));
  return day.getUTCFullYear() === y && day.getUTCMonth() === m! - 1 && day.getUTCDate() === d;
};
/** A value read from a cursor that Postgres can take as this type (a wrong one would be a 500, not a 400) */
const VALID: Record<KeyKind, (v: string) => boolean> = {
  text: (v) => v.length <= 1000,
  int: (v) => /^-?\d{1,10}$/.test(v) && Math.abs(Number(v)) <= 2_147_483_647,
  timestamptz: isRealTimestamp,
  timestamp: isRealTimestamp,
  date: isRealDate,
  uuid: (v) => UUID_RE.test(v),
};

/**
 * One sort key from a table column: its type from the column, an enum or varchar compared as text, and a
 * column that may be null given a stand-in value (null cannot be compared, so such a row would be lost).
 */
export function keyOf(col: PgColumn, dir: 'asc' | 'desc'): KeyPart {
  const t = col.getSQLType();
  const kind: KeyKind =
    t === 'integer' || t === 'smallint'
      ? 'int'
      : t === 'uuid'
        ? 'uuid'
        : t.startsWith('timestamp') && t.includes('with time zone')
          ? 'timestamptz'
          : t.startsWith('timestamp')
            ? 'timestamp'
            : t === 'date'
              ? 'date'
              : 'text';
  const nullAs: Record<KeyKind, string> = {
    text: "''",
    int: '-2147483648',
    timestamptz: "'epoch'::timestamptz",
    timestamp: "'epoch'::timestamp",
    date: "'epoch'::date",
    uuid: "'00000000-0000-0000-0000-000000000000'::uuid",
  };
  let expr: SQL = kind === 'text' ? sql`${col}::text` : sql`${col}`;
  if (!col.notNull) expr = sql`coalesce(${expr}, ${sql.raw(nullAs[kind])})`;
  return { expr, dir, kind };
}

/** The select field that carries each row's keys (text), for the next cursor; removed before the reply */
export const keysOf = (spec: KeysetSpec) =>
  sql<string[]>`array[${sql.join(
    spec.keys.map((k) => sql`(${k.expr})::text`),
    sql`, `,
  )}]::text[]`;

type Cursor = { way: 'n' | 'p'; values: string[] };

function readCursor(raw: string, spec: KeysetSpec): Cursor {
  const parts = decodeCursor(raw);
  const [sig, way, ...values] = parts ?? [];
  const ok =
    sig === spec.sig &&
    (way === 'n' || way === 'p') &&
    values.length === spec.keys.length &&
    values.every((v, i) => typeof v === 'string' && VALID[spec.keys[i]!.kind](v));
  if (!ok)
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid request data', [
      {
        path: 'cursor',
        message: 'Not a valid cursor for this list and sort: send meta.nextCursor or meta.prevCursor back',
      },
    ]);
  return { way, values: values as string[] };
}

const cast = (v: string, kind: KeyKind) => sql`${v}::${sql.raw(kind)}`;

/** The rows after (or, back = true, before) the row with these keys, in the list's sort */
function beyond(keys: KeyPart[], values: string[], back: boolean): SQL {
  const forward = (k: KeyPart) => (k.dir === 'asc') !== back;
  // every key the same way: one row comparison, which an index on the keys can use
  if (keys.every((k) => forward(k) === forward(keys[0]!))) {
    const left = sql.join(
      keys.map((k) => k.expr),
      sql`, `,
    );
    const right = sql.join(
      keys.map((k, i) => cast(values[i]!, k.kind)),
      sql`, `,
    );
    return forward(keys[0]!) ? sql`(${left}) > (${right})` : sql`(${left}) < (${right})`;
  }
  // mixed (e.g. newest first, then by name): a = x AND b > y, … one OR branch per key
  return or(
    ...keys.map((k, i) =>
      and(
        ...keys.slice(0, i).map((e, j) => sql`${e.expr} = ${cast(values[j]!, e.kind)}`),
        forward(k)
          ? sql`${k.expr} > ${cast(values[i]!, k.kind)}`
          : sql`${k.expr} < ${cast(values[i]!, k.kind)}`,
      ),
    ),
  )!;
}

export type PageMeta = { limit: number; total: number; nextCursor: string | null; prevCursor: string | null };

/**
 * One page of a list. `run` builds the query: the route's own filters AND `where`, ordered by `orderBy`,
 * at most `limit` rows, selecting `__key: keysOf(spec)` next to the row's fields.
 */
export async function keysetPage<T extends { __key: string[] }>(
  spec: KeysetSpec,
  q: { cursor?: string; limit: number },
  run: (p: { where: SQL | undefined; orderBy: SQL[]; limit: number }) => PromiseLike<T[]>,
): Promise<{ data: Omit<T, '__key'>[]; cursors: Pick<PageMeta, 'nextCursor' | 'prevCursor'> }> {
  const c = q.cursor ? readCursor(q.cursor, spec) : null;
  const back = c?.way === 'p';
  const orderBy = spec.keys.map((k) => ((k.dir === 'asc') !== back ? asc(k.expr) : desc(k.expr)));
  const fetched = await run({
    where: c ? beyond(spec.keys, c.values, back) : undefined,
    orderBy,
    limit: q.limit + 1, // one more than shown: is there a page past this one?
  });
  const more = fetched.length > q.limit;
  const rows = fetched.slice(0, q.limit);
  if (back) {
    rows.reverse();
    // nothing before it any more (deleted meanwhile): the first page
    if (!rows.length) return keysetPage(spec, { limit: q.limit }, run);
  }
  const at = (way: 'n' | 'p', key: string[]) => encodeCursor([spec.sig, way, ...key]);
  const first = rows[0]?.__key;
  const last = rows.at(-1)?.__key;
  const nextCursor = back ? (last ? at('n', last) : null) : more && last ? at('n', last) : null;
  const prevCursor = back
    ? more && first
      ? at('p', first)
      : null
    : c
      ? at('p', first ?? c.values) // an empty page past the end still leads back
      : null;
  return { data: rows.map(({ __key: _, ...row }) => row), cursors: { nextCursor, prevCursor } };
}
