// Which date and time in a pasted message means what. The rule is: read the labels first, never take "the first date".
//
//   "Sent: 20/12/2026 09:15"              when the passenger was told        (a header, never the departure)
//   "Scheduled departure: 06:40"          the departure time
//   "Scheduled arrival: 08:55"            the arrival time
//   "on 21 Dec 2026"                      the flight date (a phrase)
//   "New departure time is 06:20"         the revised time, not the scheduled one
//   "booked on 10 Dec"                    ignored: it is neither
//
// A value with no label and no phrase is used only when it is the only one that could be the answer and it sits on the
// same line as the flight number, the route or the event. When two different dates (or times) could be the departure,
// nothing is filled and the field is reported as ambiguous, so the confirm screen can say "check this".
// Every span points into the text as pasted, line breaks included, so the confirm screen can underline it.

import type { Found, Span, Today } from "./parseMessage";
import { NEW_TIME_BEFORE, dateHinglish } from "./hinglish";

export interface Ymd {
  y: number;
  m: number;
  d: number;
  yearAssumed: boolean;
}

export interface TimesRead {
  /** The flight date. */
  date?: Found<Ymd>;
  /** The scheduled departure time, "HH:MM". */
  time?: Found<string>;
  /** The revised departure time the message gives. */
  newTime?: Found<string>;
  /** When the passenger was told: the message's own sent or header date and time. */
  told?: Found<Ymd & { time: string }>;
  /** The scheduled arrival time, with its own date when the message gives one. */
  arrival?: Found<{ time: string; date?: Ymd }>;
  /** Two or more different values could be this one, so none was chosen. */
  ambiguous: Array<"date" | "time">;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_RE = "(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
const monthNumber = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;
const pad = (n: number) => String(n).padStart(2, "0");

const spanOf = (m: RegExpMatchArray, group = 0): Span => {
  const text = m[group]!;
  const start = group === 0 ? m.index! : m.index! + m[0].indexOf(text);
  return { start, end: start + text.length };
};
const overlaps = (a: Span, b: Span) => a.start < b.end && b.start < a.end;

function resolveDate(d: number, m: number, y: number | undefined, today: Today): Ymd | undefined {
  if (m < 1 || m > 12 || d < 1 || d > 31) return undefined;
  const yearAssumed = y === undefined;
  if (y === undefined) {
    // No year in the message: this year, or next if that date is long past.
    y = today.y;
    if (Date.UTC(y, m - 1, d) < Date.UTC(today.y, today.m - 1, today.d) - 183 * 86_400_000) y += 1;
  }
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return undefined;
  return { y, m, d, yearAssumed };
}

// ---- every date and every time ----------------------------------------------------------------------------

interface DateHit extends Ymd {
  span: Span;
}
interface TimeHit {
  value: string;
  span: Span;
}

function allDates(text: string, today: Today): DateHit[] {
  const raw: DateHit[] = [];
  const push = (d: number, m: number, y: number | undefined, span: Span) => {
    const r = resolveDate(d, m, y, today);
    if (r) raw.push({ ...r, span });
  };
  for (const m of text.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s-]+${MONTH_RE}\\.?(?:,?\\s+(\\d{4}))?\\b`, "gi"))) {
    push(Number(m[1]), monthNumber(m[2]!), m[3] ? Number(m[3]) : undefined, spanOf(m));
  }
  for (const m of text.matchAll(new RegExp(`\\b${MONTH_RE}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`, "gi"))) {
    push(Number(m[2]), monthNumber(m[1]!), m[3] ? Number(m[3]) : undefined, spanOf(m));
  }
  for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) push(Number(m[3]), Number(m[2]), Number(m[1]), spanOf(m));
  for (const m of text.matchAll(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/g)) {
    let y = Number(m[3]);
    if (y < 100) y += 2000;
    push(Number(m[1]), Number(m[2]), y, spanOf(m));
  }
  if (raw.length === 0) {
    const hi = dateHinglish(text);
    if (hi) push(hi.d, hi.m, hi.y, hi.span);
  }
  // Overlapping reads of the same words ("21 Dec 2026" and "Dec 2026"): keep the longer.
  raw.sort((a, b) => a.span.start - b.span.start || b.span.end - b.span.start - (a.span.end - a.span.start));
  const out: DateHit[] = [];
  for (const h of raw) if (!out.some((o) => overlaps(o.span, h.span))) out.push(h);
  return out;
}

function allTimes(text: string, dates: DateHit[]): TimeHit[] {
  const hits: TimeHit[] = [];
  const re = /\b([01]?\d|2[0-3])(?:([:.])([0-5]\d)|([0-5]\d)(?=\s*(?:hrs?|hours)\b))(?:\s*(am|pm|hrs?|hours)\b)?/gi;
  for (const m of text.matchAll(re)) {
    const sep = m[2];
    const suffix = m[5]?.toLowerCase();
    if (sep === "." && !suffix) continue; // "18.12" is a date, not 18:12
    let hour = Number(m[1]);
    const minute = m[3] ?? m[4]!;
    if (suffix === "pm" && hour < 12) hour += 12;
    if (suffix === "am" && hour === 12) hour = 0;
    const sp = spanOf(m);
    if (dates.some((d) => overlaps(sp, d.span))) continue;
    hits.push({ value: `${pad(hour)}:${minute}`, span: sp });
  }
  return hits;
}

// ---- labels -----------------------------------------------------------------------------------------------

type Kind = "told" | "flightdate" | "dep" | "arr" | "new";

const LABELS: { kind: Kind; re: RegExp }[] = [
  // A header: "Sent: 20/12/2026 09:15", "Date: Sun, 20 Dec 2026 09:15", "Received on", "On Sun, 20 Dec 2026 at 09:15, X wrote:".
  { kind: "told", re: /\b(?:sent\s+(?:on|at)\b|(?:sent|date\s+sent|received|delivered|timestamp|date)\s*[:–-]|received\s+(?:on|at)\b|(?:sent|received)\s+(?=\d))/gi },
  { kind: "told", re: /\bon\s+(?=[^\n]{0,80}\bwrote\b)/gi },
  { kind: "flightdate", re: /\b(?:date\s+of\s+(?:travel|departure|journey|flight)|(?:travel|flight|departure|journey)\s+date)\s*[:–-]?/gi },
  { kind: "arr", re: /\b(?:scheduled\s+)?(?:arrival(?:\s+time)?|arrives?|arriving|sta)\b\s*(?:at|is|on|[:–-])?/gi },
  { kind: "new", re: /\b(?:etd|(?:new|revised|updated|expected|estimated)\s+(?:departure(?:\s+time)?|time|dep)|expected|estimated|now\s+(?:departs?|departing))\b\s*(?:at|is|to|[:–-])?/gi },
  {
    kind: "dep",
    re: /\b(?:scheduled|sched\.?)\s*(?:to\s+)?(?:(?:time\s+of\s+)?(?:departure|depart|dep)\b(?:\s+time)?)?\s*(?:at|is|on|[:–-])?|\b(?:departure(?:\s+time)?|departs?|departing|std|dep\.?)\b\s*(?:at|is|on|[:–-])?/gi,
  },
];

interface LabelHit {
  kind: Kind;
  start: number;
  end: number;
  /** "new" because the words before a departure label say so ("New departure time is ..."). */
  date?: DateHit;
  time?: TimeHit;
}

const NEW_CONTEXT = /\b(now|revised|re-?scheduled|re-?timed|expected|estimated|new|updated|etd)\b[^.]*$/i;
/** The text before `at` on the same line, at most 40 characters of it. */
function before(text: string, at: number): string {
  const from = Math.max(0, at - 40);
  const chunk = text.slice(from, at);
  const nl = chunk.lastIndexOf("\n");
  return nl >= 0 ? chunk.slice(nl + 1) : chunk;
}

function labelHits(text: string): LabelHit[] {
  const raw: LabelHit[] = [];
  for (const { kind, re } of LABELS) {
    for (const m of text.matchAll(re)) {
      if (m[0].trim() === "") continue;
      let k = kind;
      // "New departure time is 06:20", "has been rescheduled to depart at 07:10": the revised time.
      if (k === "dep" && (NEW_CONTEXT.test(before(text, m.index!)) || NEW_TIME_BEFORE.test(before(text, m.index!)))) k = "new";
      raw.push({ kind: k, start: m.index!, end: m.index! + m[0].length });
    }
  }
  // Overlapping labels ("Departure date:" is also "Departure" and "date:"): keep the one that starts first, then the longer.
  raw.sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start));
  const out: LabelHit[] = [];
  for (const h of raw) if (!out.some((o) => h.start < o.end && o.start < h.end)) out.push(h);
  return out;
}

/** Attaches to each label the date and time that follow it: on the same line, or on the next when the label ends its line (OCR). */
function attach(text: string, labels: LabelHit[], dates: DateHit[], times: TimeHit[]) {
  const usedD = new Set<DateHit>();
  const usedT = new Set<TimeHit>();
  labels.forEach((lab, i) => {
    const next = labels[i + 1]?.start ?? Infinity;
    const rest = text.slice(lab.end);
    const lineEnd = rest.indexOf("\n");
    const emptyLine = lineEnd >= 0 && /^[ \t:–-]*$/.test(rest.slice(0, lineEnd));
    const reach = emptyLine ? 70 : Math.min(45, lineEnd >= 0 ? lineEnd : 45);
    const stop = Math.min(next, lab.end + reach);
    const inWindow = (s: Span) => s.start >= lab.end && s.end <= stop + 12 && s.start < stop;
    const d = dates.find((x) => !usedD.has(x) && inWindow(x.span));
    const t = times.find((x) => !usedT.has(x) && inWindow(x.span) && (!d || x.span.start >= d.span.end));
    if (d) {
      lab.date = d;
      usedD.add(d);
    }
    if (t) {
      lab.time = t;
      usedT.add(t);
    }
  });
  return { usedD, usedT };
}

// ---- reading it all ---------------------------------------------------------------------------------------

const BOOKING = /\b(?:booked|booking|issued|purchased|bought|ticketed|created|paid|refund(?:ed)?|requested)\b[^.\n]{0,18}$/i;
const ON_PHRASE = /\b(?:on|for|of|dated)\s+(?:[A-Za-z]+day,?\s+)?$/i;

const distinctDates = (hits: DateHit[]) => new Map(hits.map((h) => [`${h.y}-${h.m}-${h.d}`, h]));

/**
 * `anchors` are the spans the parser already knows are about the flight itself (flight number, route, the event word);
 * a value with no label is only trusted when it shares a line with one of them.
 */
export function readTimes(text: string, today: Today, anchors: Span[]): TimesRead {
  const dates = allDates(text, today);
  const times = allTimes(text, dates);
  const labels = labelHits(text);
  const { usedD, usedT } = attach(text, labels, dates, times);
  const out: TimesRead = { ambiguous: [] };
  const sameLine = (s: Span) => anchors.some((a) => !text.slice(Math.min(a.start, s.start), Math.max(a.end, s.end)).includes("\n"));

  // When the passenger was told.
  const told = labels.find((l) => l.kind === "told" && l.date && l.time);
  if (told?.date && told.time) {
    const { y, m, d, yearAssumed } = told.date;
    out.told = { value: { y, m, d, yearAssumed, time: told.time.value }, span: { start: told.date.span.start, end: told.time.span.end } };
  }

  // The flight date: a label or "on <date>" first; a bare date only when nothing else competes and it is about the flight.
  type Ranked = { hit: DateHit; rank: number };
  const ranked: Ranked[] = [];
  for (const lab of labels) if ((lab.kind === "flightdate" || lab.kind === "dep") && lab.date) ranked.push({ hit: lab.date, rank: 3 });
  for (const h of dates) {
    if (usedD.has(h)) continue;
    const ctx = before(text, h.span.start);
    if (BOOKING.test(ctx)) continue;
    ranked.push({ hit: h, rank: ON_PHRASE.test(ctx) ? 2 : 1 });
  }
  const top = Math.max(0, ...ranked.map((r) => r.rank));
  const pool = ranked.filter((r) => r.rank === top && (top > 1 || sameLine(r.hit.span)));
  const uniq = distinctDates(pool.map((r) => r.hit));
  if (uniq.size === 1) {
    const hit = [...uniq.values()][0]!;
    out.date = { value: { y: hit.y, m: hit.m, d: hit.d, yearAssumed: hit.yearAssumed }, span: hit.span };
  } else if (ranked.length > 0) {
    // Two different dates could be the departure, or the only candidate is not about the flight: nothing is filled.
    out.ambiguous.push("date");
  }

  // The scheduled arrival.
  const arr = labels.find((l) => l.kind === "arr" && l.time);
  if (arr?.time) {
    const d = arr.date ? { y: arr.date.y, m: arr.date.m, d: arr.date.d, yearAssumed: arr.date.yearAssumed } : undefined;
    out.arrival = { value: { time: arr.time.value, ...(d ? { date: d } : {}) }, span: arr.time.span };
  }

  // The revised departure time, from a label or from the words before a bare time.
  const labelledNew = labels.find((l) => l.kind === "new" && l.time);
  const bare = times.filter((t) => !usedT.has(t));
  const bareIsNew = (t: TimeHit) => NEW_CONTEXT.test(before(text, t.span.start)) || NEW_TIME_BEFORE.test(before(text, t.span.start));
  const newBare = bare.find(bareIsNew);
  const nt = labelledNew?.time ?? newBare;
  if (nt) out.newTime = { value: nt.value, span: nt.span };

  // The scheduled departure time: labelled first, then a lone bare time about the flight.
  const labelledDep = labels.find((l) => l.kind === "dep" && l.time);
  if (labelledDep?.time) {
    out.time = { value: labelledDep.time.value, span: labelledDep.time.span };
  } else {
    const cands = bare.filter((t) => !bareIsNew(t));
    const values = new Set(cands.map((t) => t.value));
    if (values.size === 1 && sameLine(cands[0]!.span)) out.time = { value: cands[0]!.value, span: cands[0]!.span };
    else if (cands.length > 0) out.ambiguous.push("time");
  }
  return out;
}

/** A parsed date and an "HH:MM" as the form's "YYYY-MM-DDTHH:MM". */
export const localOf = (d: { y: number; m: number; d: number }, time: string) => `${d.y}-${pad(d.m)}-${pad(d.d)}T${time}`;
