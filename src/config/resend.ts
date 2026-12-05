import { Resend } from 'resend';
import { env } from './env';

// No key (local / test) → null, and the email is only logged in the terminal
export const resend = env.RESEND_API_KEY ? new Resend(env.RESEND_API_KEY) : null;
