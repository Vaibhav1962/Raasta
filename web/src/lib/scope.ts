// What Praapya covers. The rules file is India's DGCA CAR Section 3, Series M, Part IV. Praapya's reading of its paragraphs
// 1.1, 1.2 and 1.7 (quoted in the rules file, checked against the PDF) is that the CAR reaches international flights to
// and from India, scheduled and non-scheduled operators, and foreign carriers operating to or from India:
//   1.1  "... air services within India and on international routes to/from India ..."
//   1.2  "... foreign carriers operating to/from India."
//   1.7  "This CAR shall be applicable to all scheduled and non-scheduled operators."
// So a flight with at least one end in India is in scope on any airline. A flight with neither end in India is not: Praapya
// shows a notice and no amount. This is Praapya's reading, not legal advice, and it adds no rule: it only says when Praapya
// will not say. Paragraph 3.4.2 (another flight or a refund after a long delay) is for domestic flights only, so the engine
// is told a flight is not domestic whenever the route says so (formToFacts), and it is never offered on an international one.
// Paragraph 3.6.1 says a foreign carrier may pay as its own country's regulations say instead.

import type { Form } from "./form";
import { airlineNames, airportForCode, canonicalAirline, codeForCity } from "./iata";

export type ScopeReason = "neither_end_in_india";

export interface Scope {
  /** false when Praapya will not give an amount: both ends of the route are known and neither is in India. */
  inScope: boolean;
  reasons: ScopeReason[];
  /** The flight leaves an airport in the EU or the UK, so the page also links the EU Regulation's text. */
  euUk: boolean;
  /** The flight is in scope and one end is outside India (or the passenger says it is not domestic). */
  international: boolean;
  /** International, and the airline named is not one of the Indian carriers Praapya knows: CAR 3.6.1 may apply. */
  foreignCarrier: boolean;
}

/** The EU Regulation 261/2004 on EUR-Lex. A link to the text only: Praapya says nothing about what it gives or to whom. */
export const EUR_LEX_261 = "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32004R0261";

const EU_UK = new Set(["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE", "GB"]);

const country = (place: string): string | undefined => {
  const t = place.trim();
  return t ? airportForCode(codeForCity(t))?.country : undefined;
};

/**
 * true when an end of the route is a known airport outside India, false when both ends are known airports in India,
 * undefined when that cannot be told (an end is missing or an airport Praapya does not know: not guessed at).
 */
export function routeIsInternational(form: Pick<Form, "from" | "to">): boolean | undefined {
  const ends = [country(form.from), country(form.to)];
  if (ends.some((c) => c !== undefined && c !== "IN")) return true;
  if (ends.every((c) => c === "IN")) return false;
  return undefined;
}

export function scopeOf(form: Pick<Form, "from" | "to" | "domestic" | "airline">): Scope {
  const [a, b] = [country(form.from), country(form.to)];
  const neither = a !== undefined && b !== undefined && a !== "IN" && b !== "IN";
  const international = !neither && (routeIsInternational(form) === true || (routeIsInternational(form) === undefined && form.domestic === "no"));
  const airline = canonicalAirline(form.airline.trim()).toLowerCase();
  const foreignCarrier = international && airline !== "" && !airlineNames().some((n) => n.toLowerCase() === airline);
  return {
    inScope: !neither,
    reasons: neither ? ["neither_end_in_india"] : [],
    euUk: a !== undefined && EU_UK.has(a),
    international,
    foreignCarrier,
  };
}
