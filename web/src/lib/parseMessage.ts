// The pattern parser: reads a pasted airline SMS or email with plain rules, no model.
// Every value it returns carries the span of words it came from, so the confirm
// screen can underline them. Anything it cannot read is left out for the passenger.

import type { EventType } from "../../../rules";
import { airlineForCode, airlineNames, airportForCode } from "./iata";
import { readTimes, type Ymd } from "./messageTimes";
import { FLIGHT_WORDS, airlineHinglish, delayHinglish, eventHinglish, prepare, reasonHinglish, routeHinglish } from "./hinglish";

export interface Span {
  start: number;
  end: number;
}
export interface Found<T> {
  value: T;
  span: Span;
}
export interface Today {
  y: number;
  m: number; // 1-12
  d: number;
}
export interface ParsedMessage {
  looksLikeFlightMessage: boolean;
  event?: Found<EventType>;
  /** The event was read from a word that sometimes means something else ("late"): the confirm screen asks the passenger to confirm it. */
  eventLow?: boolean;
  airline?: Found<string>;
  flightNumber?: Found<string>;
  from?: Found<string>; // IATA code
  to?: Found<string>;
  date?: Found<{ y: number; m: number; d: number; yearAssumed: boolean }>;
  /** Scheduled departure, 24 h "HH:MM". */
  time?: Found<string>;
  /** New departure time the message gives, "HH:MM". */
  newTime?: Found<string>;
  /** When the passenger was told: the message's own "Sent:" or header date and time. Never the departure. */
  told?: Found<Ymd & { time: string }>;
  /** The scheduled arrival, "HH:MM", with its own date when the message gives one. */
  arrival?: Found<{ time: string; date?: Ymd }>;
  /** Fields where two or more different values could be the answer, so none was filled: the confirm screen says "check this". */
  ambiguous?: Array<"date" | "time">;
  /** Delay the message states, in minutes. */
  delayMinutes?: Found<number>;
  /** The reason, as the airline wrote it. */
  reason?: Found<string>;
}

const span = (m: RegExpMatchArray, group = 0): Span => {
  const text = m[group]!;
  const start = group === 0 ? m.index! : m.index! + m[0].indexOf(text);
  return { start, end: start + text.length };
};

function parseEvent(text: string): Found<EventType> | undefined {
  const cancel = /\bcancel+(?:ed|led|lation)\b/i.exec(text);
  if (cancel) return { value: "cancellation", span: span(cancel) };
  const denied = /\b(?:denied boarding|offloaded|oversold|overbooked|unable to (?:accommodate|board))\b/i.exec(text);
  if (denied) return { value: "denied_boarding", span: span(denied) };
  const delay = /\b(?:delay(?:ed)?|re-?scheduled|re-?timed|postponed)\b/i.exec(text);
  if (delay) return { value: "delay", span: span(delay) };
  return undefined;
}

function parseFlight(text: string): { flight?: Found<string>; airline?: Found<string> } {
  // A two-character designator with at least one letter, then 1 to 4 digits: 6E 2134, AI101, SG 8194.
  const re = /\b([A-Z][A-Z0-9]|[0-9][A-Z])[\s-]?(\d{1,4})\b/g;
  for (const m of text.matchAll(re)) {
    const code = m[1]!;
    const airline = airlineForCode(code);
    if (!airline) continue;
    const sp = span(m);
    return { flight: { value: `${code} ${m[2]}`, span: sp }, airline: { value: airline, span: sp } };
  }
  return {};
}

function parseAirlineName(text: string): Found<string> | undefined {
  for (const name of airlineNames()) {
    const m = new RegExp(`\\b${name}\\b`, "i").exec(text);
    if (m) {
      const canonical = name === "Akasa" ? "Akasa Air" : name;
      return { value: canonical, span: span(m) };
    }
  }
  return undefined;
}

/** Airport codes that are real: a three-letter word that is not an airport ("THE", "AND") is never a route. */
const known = (code: string) => airportForCode(code) !== undefined;

function parseRoute(text: string): { from?: Found<string>; to?: Found<string> } {
  const at = (m: RegExpMatchArray, code: string, last = false): Span => {
    const i = last ? m.index! + m[0].lastIndexOf(code) : m.index! + m[0].indexOf(code);
    return { start: i, end: i + 3 };
  };
  // "from Delhi (DEL) to Mumbai (BOM)": two airport codes in brackets, in the order the message gives them.
  const bracketed = [...text.matchAll(/\(([A-Z]{3})\)/g)].filter((m) => known(m[1]!));
  if (bracketed.length >= 2 && bracketed[0]![1] !== bracketed[1]![1]) {
    const a = bracketed[0]!;
    const b = bracketed[1]!;
    return { from: { value: a[1]!, span: { start: a.index! + 1, end: a.index! + 4 } }, to: { value: b[1]!, span: { start: b.index! + 1, end: b.index! + 4 } } };
  }
  // "DEL-BOM", "DEL to BOM", "DEL → BOM", "DEL se BOM": both must be airports.
  for (const m of text.matchAll(/\b([A-Z]{3})(?:\s*(?:-|–|—|\/|>|→|to)\s*|\s+(?:se|से)\s+)([A-Z]{3})\b/g)) {
    if (!known(m[1]!) || !known(m[2]!) || m[1] === m[2]) continue;
    return { from: { value: m[1]!, span: at(m, m[1]!) }, to: { value: m[2]!, span: at(m, m[2]!, true) } };
  }
  // City names with no codes: "Delhi to Mumbai", "दिल्ली से मुंबई".
  const named = routeHinglish(text);
  return named ? { from: named.from, to: named.to } : {};
}

function parseDelay(text: string): Found<number> | undefined {
  const m = /\bdelay(?:ed)?\s+(?:of|by|for)\s+(?:about\s+)?(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?)(?:\s*(?:and\s*)?(\d+)\s*(?:minutes?|mins?))?/i.exec(text);
  if (!m) return undefined;
  const n = Number(m[1]);
  const isHours = /^h/i.test(m[2]!);
  const minutes = Math.round(isHours ? n * 60 : n) + (m[3] ? Number(m[3]) : 0);
  return minutes > 0 ? { value: minutes, span: span(m) } : undefined;
}

function parseReason(text: string): Found<string> | undefined {
  const re = /\b(?:due to|because of|owing to|on account of|reason(?: for [a-z ]+)?\s*[:-])\s*([^.,;\n]+?)(?=\s+(?:your|flight|the|we|has|have|is|was|will|are|and|please)\b|[.,;\n]|$)/i;
  const m = re.exec(text);
  if (!m || !m[1]!.trim()) return undefined;
  return { value: m[1]!.trim(), span: span(m, 1) };
}

export function parseMessage(raw: string, today: Today): ParsedMessage {
  // Devanagari digits and composed letters, with every length kept, so the spans still point into the pasted text.
  const text = prepare(raw);
  const { flight, airline: airlineFromCode } = parseFlight(text);
  const airline = airlineFromCode ?? parseAirlineName(text) ?? airlineHinglish(text);
  const route = parseRoute(text);
  const delayMinutes = parseDelay(text) ?? delayHinglish(text);
  const reason = parseReason(text) ?? reasonHinglish(text);
  const english = parseEvent(text);
  const hinglish = english ? undefined : eventHinglish(text, delayMinutes !== undefined);
  const event: Found<EventType> | undefined = english ?? (hinglish ? { value: hinglish.value, span: hinglish.span } : undefined);

  // Which date and time means what (lib/messageTimes.ts). The flight, the route and the event say which lines are about the flight.
  const anchors = [flight?.span, route.from?.span, route.to?.span, event?.span].filter((x): x is Span => x !== undefined);
  const when = readTimes(text, today, anchors);

  const flightWords = /\b(flight|airline|airways|boarding|departure|depart)\b/i.test(text) || FLIGHT_WORDS.test(text) || airline !== undefined;
  const looksLikeFlightMessage = flight !== undefined || (event !== undefined && flightWords);

  const parsed: ParsedMessage = { looksLikeFlightMessage };
  if (event) parsed.event = event;
  if (hinglish?.low) parsed.eventLow = true;
  if (airline) parsed.airline = airline;
  if (flight) parsed.flightNumber = flight;
  if (route.from) parsed.from = route.from;
  if (route.to) parsed.to = route.to;
  if (when.date) parsed.date = when.date;
  if (when.time) parsed.time = when.time;
  if (when.newTime) parsed.newTime = when.newTime;
  if (when.told) parsed.told = when.told;
  if (when.arrival) parsed.arrival = when.arrival;
  if (when.ambiguous.length > 0) parsed.ambiguous = when.ambiguous;
  if (delayMinutes) parsed.delayMinutes = delayMinutes;
  if (reason) parsed.reason = reason;
  return parsed;
}
