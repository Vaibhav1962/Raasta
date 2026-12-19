import data from "../../../data/iata.json";

interface Iata {
  airlines: Record<string, string>;
  airline_names: string[];
  /** Other ways an airline's name is written (Devanagari, spacing). The name on the right is the one in airline_names. */
  airline_aliases: Record<string, string>;
  /** `aliases` are other names for the city, romanized or in Devanagari ("Bombay", "मुंबई"). */
  airports: Record<string, { city: string; country: string; icao?: string; aliases?: string[] }>;
}

const iata = data as unknown as Iata;

export const airlineForCode = (code: string): string | undefined => iata.airlines[code.toUpperCase()];
export const airlineNames = (): string[] => iata.airline_names;
export const airportForCode = (code: string) => iata.airports[code.toUpperCase()];

/** The airport's ICAO code, when it has one in the data (used only for the weather report). */
export const icaoForCode = (code: string): string | undefined => iata.airports[code.toUpperCase()]?.icao;

/** true when both airports are in India, false when either is known to be abroad, otherwise unknown. */
export function isDomesticRoute(from: string, to: string): boolean | undefined {
  const a = airportForCode(from);
  const b = airportForCode(to);
  if (!a || !b) return undefined;
  return a.country === "IN" && b.country === "IN";
}

/** How a place or an airline name is compared: one form of Devanagari, single spaces, lower case. */
export const fold = (text: string): string => text.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();

/** Every name a place goes by (its city and its aliases), with the airport codes that carry it. */
function nameIndex(): Map<string, string[]> {
  const index = new Map<string, string[]>();
  for (const [code, a] of Object.entries(iata.airports)) {
    for (const name of [a.city, ...(a.aliases ?? [])]) {
      const key = fold(name);
      const codes = index.get(key) ?? [];
      if (!codes.includes(code)) codes.push(code);
      index.set(key, codes);
    }
  }
  return index;
}
const NAMES = nameIndex();

/**
 * Place names a route can be written with, those that belong to one airport only: "Goa" has two airports, so it is left
 * out and the passenger says which. Longest first, so "Abu Dhabi" is tried before anything shorter.
 */
export function placeNames(): { name: string; code: string }[] {
  return [...NAMES.entries()]
    .filter(([, codes]) => codes.length === 1)
    .map(([name, codes]) => ({ name, code: codes[0]! }))
    .sort((a, b) => b.name.length - a.name.length);
}

/** The airport code for a place name the passenger sees ("Delhi", "Bombay", "दिल्ली"); a code is returned as it is; unknown text is returned unchanged. */
export function codeForCity(text: string): string {
  const t = text.trim();
  if (/^[A-Za-z]{3}$/.test(t) && iata.airports[t.toUpperCase()]) return t.toUpperCase();
  const hit = NAMES.get(fold(t));
  return hit ? hit[0]! : t;
}

/** An airline's name as it is written in airline_names, given another spelling of it; the text unchanged when there is none. */
export function canonicalAirline(text: string): string {
  const key = fold(text);
  const own = iata.airline_names.find((n) => fold(n) === key);
  if (own) return own;
  const alias = Object.entries(iata.airline_aliases ?? {}).find(([a]) => fold(a) === key);
  return alias ? alias[1] : text;
}

/** Devanagari names and other spellings of the airlines, longest first, with the name each stands for. */
export function airlineAliases(): [string, string][] {
  return Object.entries(iata.airline_aliases ?? {}).sort((a, b) => b[0].length - a[0].length);
}
