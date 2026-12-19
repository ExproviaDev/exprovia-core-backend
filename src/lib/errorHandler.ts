import type { ErrorHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { AppError } from './errors';
import { env } from '../config/env';
import type { AppEnv } from '../types';

// postgres-js error কখনো সরাসরি আসে, কখনো Drizzle-এর error-এর cause-এ থাকে
const pgCode = (err: unknown): string | undefined => {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code ?? e?.cause?.code;
};

/**
 * Beside details, the same errors keyed by path: { fullName: "…", "answers.notice-period": "…" } (the
 * first message of each path). Only added, so readers of details are not affected.
 */
function fieldsOf(details: unknown): { fields?: Record<string, string> } {
  if (!Array.isArray(details) || !details.length) return {};
  const fields: Record<string, string> = {};
  for (const d of details as { path?: unknown; message?: unknown }[])
    if (typeof d?.path === 'string' && typeof d.message === 'string' && !(d.path in fields))
      fields[d.path] = d.message;
  return Object.keys(fields).length ? { fields } : {};
}

export const errorHandler: ErrorHandler<AppEnv> = (err, c) => {
  const requestId = c.get('requestId');

  if (err instanceof AppError) {
    const retryAfter = (err.details as { retryAfter?: unknown } | undefined)?.retryAfter;
    if (err.status === 429 && typeof retryAfter === 'number') c.header('Retry-After', String(retryAfter));
    return c.json(
      {
        success: false,
        error: { code: err.code, message: err.message, details: err.details, ...fieldsOf(err.details) },
        requestId,
      },
      err.status,
    );
  }
  if (err instanceof HTTPException) {
    return c.json(
      { success: false, error: { code: 'HTTP_ERROR', message: err.message || 'Request failed' }, requestId },
      err.status,
    );
  }
  const code = pgCode(err);
  if (code === '23505') {
    return c.json(
      {
        success: false,
        error: { code: 'CONFLICT', message: 'A record with the same unique value already exists' },
        requestId,
      },
      409,
    );
  }
  // a CHECK constraint (e.g. a link label without its href): the input is wrong, not the server
  if (code === '23514') {
    return c.json(
      {
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Some fields do not fit together' },
        requestId,
      },
      400,
    );
  }
  if (code === '23503') {
    return c.json(
      {
        success: false,
        error: { code: 'REFERENCE_ERROR', message: 'Related record does not exist or is still in use' },
        requestId,
      },
      409,
    );
  }

  console.error(`[${requestId}]`, err);
  return c.json(
    {
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: env.isProd ? 'Something went wrong' : String((err as Error)?.message ?? err),
      },
      requestId,
    },
    500,
  );
};
