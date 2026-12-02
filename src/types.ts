import type { RequestIdVariables } from 'hono/request-id';
import type { Site, UserRole } from './db/schema';

export type AuthUser = { id: string; email: string; role: UserRole };

export type AppEnv = {
  Variables: RequestIdVariables & {
    site: Site;      // siteAuth set করে (public routes)
    user: AuthUser;  // adminAuth set করে (admin routes)
  };
};
