import { pgEnum } from 'drizzle-orm/pg-core';

// draft / published / archived, shared by services and solutions. In its own file so
// services.ts and solutions.ts can import each other (relations) without a load-order problem.
export const SERVICE_STATUSES = ['draft', 'published', 'archived'] as const;
export type ServiceStatus = (typeof SERVICE_STATUSES)[number];
export const serviceStatus = pgEnum('service_status', SERVICE_STATUSES);
