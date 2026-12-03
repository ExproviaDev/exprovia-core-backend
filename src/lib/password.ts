import { hash, verify } from '@node-rs/argon2';

// argon2id with the library defaults (memory-hard; safe for admin passwords)
export const hashPassword = (plain: string): Promise<string> => hash(plain);

// Never throws on a malformed hash: a bad hash is simply "wrong password"
export async function verifyPassword(passwordHash: string, plain: string): Promise<boolean> {
  try {
    return await verify(passwordHash, plain);
  } catch {
    return false;
  }
}
