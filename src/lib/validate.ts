import { zValidator } from '@hono/zod-validator';
import type { ValidationTargets } from 'hono';
import type { z } from 'zod';
import { AppError } from './errors';

// সব route-এ একই 400 format পেতে zValidator-এর wrapper
export const validate = <T extends keyof ValidationTargets, S extends z.ZodType>(target: T, schema: S) =>
  zValidator(target, schema, (result) => {
    if (!result.success) throw invalidData(result.error);
  });

const invalidData = (e: { issues: readonly { path: PropertyKey[]; message: string }[] }) =>
  new AppError(
    400,
    'VALIDATION_ERROR',
    'Invalid request data',
    e.issues.map((i) => ({ path: i.path.map(String).join('.'), message: i.message })),
  );

/** The same 400, for a body whose schema is only known inside the handler (or is a multipart form) */
export function parseOr400<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) throw invalidData(result.error);
  return result.data;
}
