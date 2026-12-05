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

export const errorHandler: ErrorHandler<AppEnv> = (err, c) => {
  const requestId = c.get('requestId');

  if (err instanceof AppError) {
    return c.json(
      { success: false, error: { code: err.code, message: err.message, details: err.details }, requestId },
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
