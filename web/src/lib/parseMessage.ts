// The pattern parser: reads a pasted airline SMS or email with plain rules, no model.
// Every value it returns carries the span of words it came from, so the confirm
// screen can underline them. Anything it cannot read is left out for the passenger.

import type { EventType } from "../../../rules";
import { airlineForCode, airlineNames } from "./iata";
import { FLIGHT_WORDS, NEW_TIME_BEFORE, airlineHinglish, dateHinglish, delayHinglish, eventHinglish, prepare, reasonHinglish, routeHinglish } from "./hinglish";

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
  /** Delay the message states, in minutes. */
  delayMinutes?: Found<number>;
  /** The reason, as the airline wrote it. */
  reason?: Found<string>;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_RE = "(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
const monthNumber = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;

const span = (m: RegExpMatchArray, group = 0): Span => {
  const text = m[group]!;
  const start = group === 0 ? m.index! : m.index! + m[0].indexOf(text);
  return { start, end: start + text.length };
};
const overlaps = (a: Span, b: Span) => a.start < b.end && b.start < a.end;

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

function parseRoute(text: string): { from?: Found<string>; to?: Found<string> } {
  const m = /\b([A-Z]{3})(?:\s*(?:-|–|—|\/|>|→|to)\s*|\s+(?:se|से)\s+)([A-Z]{3})\b/.exec(text);
  if (!m) {
    const named = routeHinglish(text);
    return named ? { from: named.from, to: named.to } : {};
  }
  const first = m.index! + m[0].indexOf(m[1]!);
  const second = m.index! + m[0].lastIndexOf(m[2]!);
  return {
    from: { value: m[1]!, span: { start: first, end: first + 3 } },
    to: { value: m[2]!, span: { start: second, end: second + 3 } },
  };
}

function parseDate(text: string, today: Today): ParsedMessage["date"] {
  const dayMonth = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s-]+${MONTH_RE}\\.?(?:,?\\s+(\\d{4}))?\\b`, "i").exec(text);
  const monthDay = new RegExp(`\\b${MONTH_RE}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`, "i").exec(text);
  const numeric = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/.exec(text);

  let d: number | undefined;
  let m: number | undefined;
  let y: number | undefined;
  let found: RegExpExecArray | null = null;
  if (dayMonth) {
    found = dayMonth;
    d = Number(dayMonth[1]);
    m = monthNumber(dayMonth[2]!);
    y = dayMonth[3] ? Number(dayMonth[3]) : undefined;
  } else if (monthDay) {
    found = monthDay;
    m = monthNumber(monthDay[1]!);
    d = Number(monthDay[2]);
    y = monthDay[3] ? Number(monthDay[3]) : undefined;
  } else if (numeric) {
    found = numeric;
    d = Number(numeric[1]);
    m = Number(numeric[2]);
    y = Number(numeric[3]);
    if (y < 100) y += 2000;
  }
  if (!found) {
    const hi = dateHinglish(text);
    if (!hi) return undefined;
    return resolveDate(hi.d, hi.m, hi.y, hi.span, today);
  }
  if (!d || !m) return undefined;
  return resolveDate(d, m, y, span(found), today);
}

function resolveDate(d: number, m: number, y: number | undefined, where: Span, today: Today): ParsedMessage["date"] {
  if (m < 1 || m > 12 || d < 1 || d > 31) return undefined;
  const yearAssumed = y === undefined;
  if (y === undefined) {
    // No year in the message: this year, or next if that date is long past.
    y = today.y;
    const candidate = Date.UTC(y, m - 1, d);
    if (candidate < Date.UTC(today.y, today.m - 1, today.d) - 183 * 86_400_000) y += 1;
  }
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return undefined;
  return { value: { y, m, d, yearAssumed }, span: where };
}

interface TimeHit {
  value: string;
  span: Span;
  context: string;
}

function findTimes(text: string, dateSpan?: Span): TimeHit[] {
  const hits: TimeHit[] = [];
  const re = /\b([01]?\d|2[0-3])(?:([:.])([0-5]\d)|([0-5]\d)(?=\s*(?:hrs?|hours)\b))\s*(am|pm|hrs?|hours)?/gi;
  for (const m of text.matchAll(re)) {
    const sep = m[2];
    const suffix = m[5]?.toLowerCase();
    if (sep === "." && !suffix) continue; // "18.12" is a date, not 18:12
    let hour = Number(m[1]);
    const minute = m[3] ?? m[4]!;
    if (suffix === "pm" && hour < 12) hour += 12;
    if (suffix === "am" && hour === 12) hour = 0;
    const sp = span(m);
    if (dateSpan && overlaps(sp, dateSpan)) continue;
    hits.push({
      value: `${String(hour).padStart(2, "0")}:${minute}`,
      span: sp,
      context: text.slice(Math.max(0, sp.start - 40), sp.start).toLowerCase(),
    });
  }
  return hits;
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
  const date = parseDate(text, today);
  const times = findTimes(text, date?.span);
  const isNew = (t: TimeHit) => /\b(now|revised|re-?scheduled|re-?timed|expected|estimated|new|etd)\b[^.]*$/.test(t.context) || NEW_TIME_BEFORE.test(t.context);
  const sched = times.find((t) => !isNew(t));
  const fresh = times.find(isNew);
  const delayMinutes = parseDelay(text) ?? delayHinglish(text);
  const reason = parseReason(text) ?? reasonHinglish(text);
  const english = parseEvent(text);
  const hinglish = english ? undefined : eventHinglish(text, delayMinutes !== undefined);
  const event: Found<EventType> | undefined = english ?? (hinglish ? { value: hinglish.value, span: hinglish.span } : undefined);

  const flightWords = /\b(flight|airline|airways|boarding|departure|depart)\b/i.test(text) || FLIGHT_WORDS.test(text) || airline !== undefined;
  const looksLikeFlightMessage = flight !== undefined || (event !== undefined && flightWords);

  const parsed: ParsedMessage = { looksLikeFlightMessage };
  if (event) parsed.event = event;
  if (hinglish?.low) parsed.eventLow = true;
  if (airline) parsed.airline = airline;
  if (flight) parsed.flightNumber = flight;
  if (route.from) parsed.from = route.from;
  if (route.to) parsed.to = route.to;
  if (date) parsed.date = date;
  if (sched) parsed.time = { value: sched.value, span: sched.span };
  if (fresh) parsed.newTime = { value: fresh.value, span: fresh.span };
  if (delayMinutes) parsed.delayMinutes = delayMinutes;
  if (reason) parsed.reason = reason;
  return parsed;
}
