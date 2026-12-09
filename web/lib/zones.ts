/* Zone catalog and search for the picker. Uses Intl.supportedValuesOf when
 * available, with a curated fallback for older browsers. */
import { zoneName, zoneAbbr } from './tz';

export type ZoneEntry = { id: string; city: string; region: string; search: string; primed: boolean };

const POPULAR = [
  'America/Denver', 'Africa/Lagos', 'America/Phoenix', 'America/New_York',
  'America/Chicago', 'America/Los_Angeles', 'Europe/London', 'Europe/Paris',
  'Asia/Dubai', 'Asia/Kolkata', 'Asia/Calcutta', 'Asia/Manila', 'Asia/Singapore', 'Asia/Tokyo',
  'Australia/Sydney', 'Africa/Johannesburg', 'Africa/Nairobi', 'UTC',
];

// Extra search terms per zone: abbreviations (standard and daylight, so "MST"
// finds Denver even in July), countries, nicknames.
const ALIASES: Record<string, string> = {
  'America/Denver': 'MST MDT mountain time provo utah usa united states',
  'America/Edmonton': 'MST MDT mountain time canada',
  'America/Phoenix': 'MST arizona no dst usa united states',
  'America/Los_Angeles': 'PST PDT pacific time usa united states california',
  'America/Vancouver': 'PST PDT pacific time canada',
  'America/Anchorage': 'AKST AKDT alaska usa',
  'Pacific/Honolulu': 'HST hawaii usa',
  'America/New_York': 'EST EDT eastern time usa united states',
  'America/Toronto': 'EST EDT eastern time canada',
  'America/Chicago': 'CST CDT central time usa united states',
  'America/Mexico_City': 'CST mexico',
  'America/Sao_Paulo': 'BRT brazil brasilia',
  'America/Argentina/Buenos_Aires': 'ART argentina',
  'Europe/London': 'GMT BST britain uk england united kingdom',
  'Europe/Dublin': 'IST GMT ireland',
  'Europe/Paris': 'CET CEST central european france',
  'Europe/Berlin': 'CET CEST central european germany',
  'Europe/Madrid': 'CET CEST spain',
  'Europe/Rome': 'CET CEST italy',
  'Europe/Amsterdam': 'CET CEST netherlands',
  'Europe/Lisbon': 'WET WEST portugal',
  'Europe/Athens': 'EET EEST greece',
  'Europe/Istanbul': 'TRT turkey',
  'Europe/Moscow': 'MSK russia',
  'Africa/Lagos': 'WAT nigeria west africa naija abuja',
  'Africa/Accra': 'GMT ghana',
  'Africa/Abidjan': 'GMT ivory coast cote divoire',
  'Africa/Johannesburg': 'SAST south africa',
  'Africa/Nairobi': 'EAT kenya east africa',
  'Africa/Cairo': 'EET egypt',
  'Africa/Casablanca': 'morocco',
  'Africa/Kinshasa': 'WAT congo drc',
  'Africa/Addis_Ababa': 'EAT ethiopia',
  'Asia/Dubai': 'GST gulf uae emirates abu dhabi',
  'Asia/Riyadh': 'AST saudi arabia',
  'Asia/Jerusalem': 'IST israel',
  'Asia/Karachi': 'PKT pakistan',
  'Asia/Kolkata': 'IST india mumbai delhi bangalore calcutta',
  'Asia/Calcutta': 'IST india mumbai delhi bangalore kolkata',
  'America/Buenos_Aires': 'ART argentina',
  'Asia/Dhaka': 'BST bangladesh',
  'Asia/Bangkok': 'ICT thailand',
  'Asia/Jakarta': 'WIB indonesia',
  'Asia/Shanghai': 'CST china beijing',
  'Asia/Hong_Kong': 'HKT hong kong',
  'Asia/Singapore': 'SGT',
  'Asia/Manila': 'PHT philippines',
  'Asia/Tokyo': 'JST japan',
  'Asia/Seoul': 'KST korea',
  'Australia/Sydney': 'AEST AEDT eastern australia melbourne',
  'Australia/Brisbane': 'AEST queensland australia',
  'Australia/Adelaide': 'ACST ACDT australia',
  'Australia/Perth': 'AWST western australia',
  'Pacific/Auckland': 'NZST NZDT new zealand',
  UTC: 'UTC universal coordinated zulu',
};

// Zones whose Intl short name is "GMT+X" but that have a well-known abbreviation.
const ABBR_OVERRIDES: Record<string, string> = { 'Africa/Lagos': 'WAT', 'Africa/Kinshasa': 'WAT' };
const CITY_OVERRIDES: Record<string, string> = { 'America/Denver': 'Provo' };
const REGION_OVERRIDES: Record<string, string> = { 'America/Denver': 'Utah' };

let entries: ZoneEntry[] | null = null;
let ids: Set<string> | null = null;

export function cityName(id: string) {
  if (CITY_OVERRIDES[id]) return CITY_OVERRIDES[id];
  const p = id.split('/');
  return p[p.length - 1].replace(/_/g, ' ');
}

export function regionName(id: string) {
  if (REGION_OVERRIDES[id]) return REGION_OVERRIDES[id];
  const p = id.split('/');
  if (p.length === 1) return '';
  return (p.length === 3 ? p[1] : p[0]).replace(/_/g, ' ');
}

function listIds() {
  let list: string[];
  try {
    list = (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf('timeZone').slice();
  } catch {
    list = Object.keys(ALIASES);
  }
  if (!list.includes('UTC')) list.push('UTC');
  return list;
}

function init() {
  if (entries) return entries;
  entries = listIds().map((id) => {
    const city = cityName(id);
    const region = regionName(id);
    const terms = [city, region, id.replace(/[_/]/g, ' '), ALIASES[id] || ''];
    return { id, city, region, search: terms.join(' ').toLowerCase(), primed: false };
  });
  entries.sort((a, b) => a.city.localeCompare(b.city));
  ids = new Set(entries.map((e) => e.id));
  return entries;
}

/** Adds each zone's live short and long names to its search terms, in chunks to keep the UI responsive. */
export function primeNames() {
  const list = init();
  const now = new Date();
  let i = 0;
  (function step() {
    const end = Math.min(i + 40, list.length);
    for (; i < end; i++) {
      const e = list[i];
      if (e.primed) continue;
      try {
        e.search += (` ${zoneName(e.id, now, 'short')} ${zoneName(e.id, now, 'long')}`).toLowerCase();
      } catch { /* skip zones Intl can't format */ }
      e.primed = true;
    }
    if (i < list.length) setTimeout(step, 0);
  })();
}

export const allZones = () => init();

export function popularZones() {
  const byId = new Map(init().map((e) => [e.id, e]));
  return [...new Set(POPULAR.map((id) => byId.get(id)).filter((e): e is ZoneEntry => !!e))];
}

export function isValidZone(id: unknown): id is string {
  init();
  return typeof id === 'string' && !!ids && ids.has(id);
}

export function searchZones(query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const hits = init().filter((e) => e.search.includes(q));
  const score = (e: ZoneEntry) => {
    let s = 2;
    if (e.city.toLowerCase().startsWith(q)) s = 0;
    else if ((` ${e.search} `).includes(` ${q} `)) s = 1;
    return s - (POPULAR.includes(e.id) ? 0.5 : 0); // well-known zones first
  };
  return hits.sort((a, b) => score(a) - score(b) || a.city.localeCompare(b.city));
}

export const abbr = (tz: string, date: Date) => zoneAbbr(tz, date, ABBR_OVERRIDES[tz]);
export const city = cityName;

export function genericName(tz: string, date: Date) {
  const name = zoneName(tz, date, 'longGeneric');
  return /^GMT/i.test(name) ? regionName(tz) || name : name;
}

/** The zone this device's clock is set to, if it is a known zone. */
export function deviceZone() {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz && isValidZone(tz) ? tz : null;
  } catch {
    return null;
  }
}
