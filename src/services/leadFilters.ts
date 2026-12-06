import { and, eq, gte, ilike, lte, not, or, type SQL } from 'drizzle-orm';
import { leads, type LeadStatus, type SyncStatus } from '../db/schema';
import { likePattern } from '../lib/pagination';
import { canEmail } from './suppression.service';

export type LeadFilter = {
  siteId?: string;
  status?: LeadStatus;
  syncStatus?: SyncStatus;
  canEmail?: 'yes' | 'no';
  from?: Date;
  to?: Date;
  q?: string;
};

/** The lead list filters, shared by the list, the CSV and "email everyone in this list" */
export function leadFilters(q: LeadFilter) {
  const conds: SQL[] = [];
  if (q.siteId) conds.push(eq(leads.sourceSiteId, q.siteId));
  if (q.status) conds.push(eq(leads.status, q.status));
  if (q.canEmail === 'yes') conds.push(canEmail());
  if (q.canEmail === 'no') conds.push(not(canEmail()));
  if (q.syncStatus) conds.push(eq(leads.thirdPartySyncStatus, q.syncStatus));
  if (q.from) conds.push(gte(leads.createdAt, q.from));
  if (q.to) conds.push(lte(leads.createdAt, q.to));
  if (q.q) conds.push(or(ilike(leads.fullName, likePattern(q.q)), ilike(leads.email, likePattern(q.q)))!);
  return conds.length ? and(...conds) : undefined;
}
