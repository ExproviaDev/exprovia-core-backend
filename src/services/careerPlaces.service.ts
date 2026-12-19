import { CITY_LINES, COUNTRY_CODES, US_STATES } from '../lib/cityData';
import { timeZoneLabel } from '../lib/timeZones';

/*
 * Where a job is. The dashboard picks a city (or, for a remote job, countries) from these lists, and the
 * line the website shows ("Austin, TX", "Dhaka, Bangladesh", "Anywhere") is made here from what was picked.
 */

export type Place = { city: string; region: string | null; country: string };

const names = new Intl.DisplayNames('en', { type: 'region' });
/** "BD" → "Bangladesh" */
export const countryName = (code: string) => names.of(code) ?? code;

const CODES = new Set(COUNTRY_CODES);
export const isCountry = (code: string) => CODES.has(code);
export const COUNTRIES = COUNTRY_CODES.map((code) => ({ code, name: countryName(code) })).sort((a, b) =>
  a.name.localeCompare(b.name, 'en'),
);

/** Small letters, no accents, words apart by one space: "São Paulo" → "sao paulo" */
const fold = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

const keyOfPlace = (p: Place) => `${p.city}|${p.region ?? ''}|${p.country}`;

type Entry = { place: Place; city: string; words: string };
let loaded: { entries: Entry[]; keys: Set<string> } | null = null;
/** Read on first use: only the job editor needs it */
function cities() {
  if (loaded) return loaded;
  const states = new Map(US_STATES.split('\n').map((l) => l.split('|') as [string, string]));
  const lines = CITY_LINES.split('\n');
  const entries = lines.map((line) => {
    const [city, region, country] = line.split('|') as [string, string, string];
    const state = country === 'US' ? (states.get(region) ?? '') : '';
    return {
      place: { city, region: region || null, country },
      city: fold(city),
      words: ` ${fold(`${city} ${region} ${state} ${countryName(country)} ${country}`)}`,
    };
  });
  return (loaded = { entries, keys: new Set(lines) });
}

/** Is it a city of the list, spelled as the list has it? */
export const isKnownPlace = (p: Place) => cities().keys.has(keyOfPlace(p));

/** "Austin, TX, United States", "Dhaka, Bangladesh" — what the picker shows */
export const placeLabel = (p: Place) =>
  [p.city, p.region === p.city ? null : p.region, countryName(p.country)].filter(Boolean).join(', ');

/** Cities for what was typed ("aus", "austin tx", "dhaka bangladesh"): names that start with it, biggest first */
export function searchPlaces(q: string, limit = 12) {
  const typed = fold(q);
  if (!typed) return [];
  const words = typed.split(' ').map((w) => ` ${w}`);
  const first: Place[] = [];
  const rest: Place[] = [];
  for (const e of cities().entries) {
    if (!words.every((w) => e.words.includes(w))) continue;
    if (e.city.startsWith(typed) || typed.startsWith(`${e.city} `)) first.push(e.place);
    else if (rest.length < limit) rest.push(e.place);
    if (first.length >= limit) break;
  }
  return [...first, ...rest].slice(0, limit).map((p) => ({ ...p, label: placeLabel(p) }));
}

/** The place columns of a job as one value */
export const placeOf = (j: {
  jobCity: string | null;
  jobRegion: string | null;
  jobCountry: string | null;
}): Place | null =>
  j.jobCity && j.jobCountry ? { city: j.jobCity, region: j.jobRegion, country: j.jobCountry } : null;

/**
 * The location line of the website, with the time zone when the job asks for one:
 * "Anywhere (Bangladesh Time, UTC+6)". '' while an office job has no city yet.
 */
export function locationText(
  workplace: 'remote' | 'hybrid' | 'on_site',
  place: Place | null,
  countries: string[],
  timeZone: string | null,
) {
  const where = workplace === 'remote' ? countriesText(countries) : place ? cityText(place) : '';
  return where && timeZone ? `${where} (${timeZoneLabel(timeZone)})` : where;
}

const cityText = (p: Place) =>
  `${p.city}, ${p.country === 'US' && p.region ? p.region : countryName(p.country)}`;

function countriesText(countries: string[]) {
  if (!countries.length) return 'Anywhere';
  const shown = countries.map(countryName);
  return shown.length <= 3
    ? shown.join(', ')
    : `${shown.slice(0, 2).join(', ')} and ${shown.length - 2} more`;
}
