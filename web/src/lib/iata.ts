import data from "../../../data/iata.json";

interface Iata {
  airlines: Record<string, string>;
  airline_names: string[];
  airports: Record<string, { city: string; country: string }>;
}

const iata = data as unknown as Iata;

export const airlineForCode = (code: string): string | undefined => iata.airlines[code.toUpperCase()];
export const airlineNames = (): string[] => iata.airline_names;
export const airportForCode = (code: string) => iata.airports[code.toUpperCase()];

/** true when both airports are in India, false when either is known to be abroad, otherwise unknown. */
export function isDomesticRoute(from: string, to: string): boolean | undefined {
  const a = airportForCode(from);
  const b = airportForCode(to);
  if (!a || !b) return undefined;
  return a.country === "IN" && b.country === "IN";
}
