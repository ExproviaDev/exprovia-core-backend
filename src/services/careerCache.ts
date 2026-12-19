import { cache, cached } from './cache.service';
import { utcTodayString } from './careerOpen';

/*
 * The careers answers of the public API, cached per website for 5 minutes. Every key starts with
 * "careers:", so a save in the dashboard clears them all at once (careers data is small).
 * The job lists and pages carry today's UTC date in their key: after midnight a job past its closing
 * day is never served from yesterday's cache.
 */
const TTL = 300;

export const careerCached = <T>(siteId: string, parts: string[], fn: () => Promise<T>, daily = false) =>
  cached(['careers', siteId, ...(daily ? [utcTodayString()] : []), ...parts].join(':'), TTL, fn);

/** After any careers change in the dashboard */
export const clearCareersCache = () => cache.delByPrefix('careers:');
