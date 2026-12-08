import { AppError } from '../lib/errors';

/** postgres-js puts the code on the error or on its cause (Drizzle wraps it) */
const pgCode = (err: unknown) => {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code ?? e?.cause?.code;
};

/** Run a write; a unique clash (slug or anchor taken) becomes a 409 with a plain message */
export async function uniqueOr409<T>(message: string, write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (err) {
    if (pgCode(err) === '23505') throw new AppError(409, 'SLUG_TAKEN', message);
    throw err;
  }
}
