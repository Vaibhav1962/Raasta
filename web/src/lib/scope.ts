// What Raasta covers. The rules file is India's DGCA CAR Section 3, Series M, Part IV, and nothing in it says it
// reaches a flight to or from another country or an airline Raasta does not know. So a route that leaves India, or
// an airline outside the list, gets a plain notice and no amount (lib/form.ts evaluate). This adds no rule and
// decides nothing about what is owed: it only says when Raasta will not say.

import type { Form } from "./form";
import { airlineNames, airportForCode, canonicalAirline, codeForCity } from "./iata";

export type ScopeReason = "international" | "airline_not_supported";

export interface Scope {
  /** false when Raasta will not give an amount: the route leaves India, or the airline is not one it covers. */
  inScope: boolean;
  reasons: ScopeReason[];
  /** One end of the route is in the EU or the UK, so the notice also links the EU Regulation's text. */
  euUk: boolean;
}

/** The EU Regulation 261/2004 on EUR-Lex. A link to the text only: Raasta says nothing about what it gives or to whom. */
export const EUR_LEX_261 = "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32004R0261";

const EU_UK = new Set(["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE", "GB"]);

const country = (place: string): string | undefined => {
  const t = place.trim();
  return t ? airportForCode(codeForCity(t))?.country : undefined;
};

/**
 * Where a claim stands against what Raasta covers. International when either end is a known airport outside India,
 * or the passenger answered "not a domestic flight". An airport Raasta does not know is not guessed at: it neither
 * makes a route international nor covered. An airline is outside the list when one is named and it is not on it.
 */
export function scopeOf(form: Pick<Form, "from" | "to" | "domestic" | "airline">): Scope {
  const ends = [country(form.from), country(form.to)];
  const abroad = ends.some((c) => c !== undefined && c !== "IN");
  const reasons: ScopeReason[] = [];
  if (abroad || form.domestic === "no") reasons.push("international");
  const airline = canonicalAirline(form.airline.trim()).toLowerCase();
  if (airline && !airlineNames().some((n) => n.toLowerCase() === airline)) reasons.push("airline_not_supported");
  return { inScope: reasons.length === 0, reasons, euUk: ends.some((c) => c !== undefined && EU_UK.has(c)) };
}
