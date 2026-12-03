import { createHash, randomBytes } from 'node:crypto';

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export function generateSiteKey() {
  const raw = `exp_live_${randomBytes(24).toString('base64url')}`;
  return { raw, hash: sha256(raw), prefix: raw.slice(0, 14) };
}

export const generateSecret = () => randomBytes(32).toString('hex');
