import data from "../../../data/iata.json";

interface Iata {
  airlines: Record<string, string>;
  airline_names: string[];
  airports: Record<string, { city: string; country: string; icao?: string }>;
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

/** The airport code for a city name the passenger sees ("Delhi" gives "DEL"); a code is returned as it is; unknown text is returned unchanged. */
export function codeForCity(text: string): string {
  const t = text.trim();
  if (/^[A-Za-z]{3}$/.test(t) && iata.airports[t.toUpperCase()]) return t.toUpperCase();
  const hit = Object.entries(iata.airports).find(([, a]) => a.city.toLowerCase() === t.toLowerCase());
  return hit ? hit[0] : t;
}
