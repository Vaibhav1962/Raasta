// The checker. It reads a finished letter and confirms, independently of whatever wrote it,
// that every rupee amount, duration, date and time comes from the engine's outcome or the
// confirmed facts, that every quote is character for character in the rules file, that
// the flight, route and date match what the passenger confirmed, and that nothing promises
// what the rules do not. A letter that fails is replaced by the standard template.

import type { Facts, Outcome, RulesFile } from "../rules";

export interface CheckInput {
  text: string;
  outcome: Outcome;
  facts: Facts;
  rules: RulesFile;
  /** The route as confirmed, when there is one. */
  route?: { from: string; to: string };
  /** Extra durations the letter may state, in minutes (the reply window, for example). */
  allowedDurations?: number[];
  /** Extra dates the letter may state: when earlier steps were taken. ISO or "YYYY-MM-DDTHH:MM". */
  allowedDates?: string[];
  /** Text that must appear, such as a Case ID. */
  requiredText?: string[];
}

export interface CheckResult {
  ok: boolean;
  /** Rupee amounts, durations, dates, times and percentages found, and any that do not match. */
  numbers: { checked: number; failures: string[] };
  /** Quoted passages found (not counting the airline's own words), and any not in the rules file. */
  quotes: { checked: number; failures: string[] };
  /** Cited paragraph numbers found, and any not in the rules file. */
  citations: { checked: number; failures: string[] };
  /** Flight, route and date against the confirmed facts. */
  details: { failures: string[] };
  /** Promising words the rules file does not use itself. */
  banned: { found: string[] };
}

/** A rupee amount: Rs. or INR at the start of a word, or the rupee sign. */
const RUPEE = /(?<![A-Za-z])(?:Rs\.?|INR)\s?(\d[\d,]*(?:\.\d+)?)|₹\s?(\d[\d,]*(?:\.\d+)?)/gi;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const BANNED = ["guaranteed", "guarantee", "legal action", "penalty", "penalties", "lawsuit", "sue", "sued", "illegal", "violation", "fraud"];

interface Wall {
  y: number;
  mo: number;
  d: number;
  hhmm: string;
}

function wall(iso: unknown): Wall | null {
  if (typeof iso !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso);
  return m ? { y: Number(m[1]), mo: Number(m[2]), d: Number(m[3]), hhmm: `${m[4]}:${m[5]}` } : null;
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function allowedMinutes(i: CheckInput): Set<number> {
  const out = new Set<number>(i.allowedDurations ?? []);
  const d = i.outcome.derived;
  for (const v of [d.noticeMinutes, d.effectiveNoticeMinutes, d.blockMinutes, d.delayMinutes, d.alternateOffsetMinutes]) {
    if (typeof v === "number") out.add(Math.abs(v));
  }
  for (const e of i.outcome.entitlements) if (e.threshold) out.add(e.threshold.delayMinutes);
  // The rule thresholds the letter may name in words.
  const r = i.rules.rules;
  out.add(r["cancel.notice"].informed_up_to_minutes);
  out.add(r["cancel.notice"].informed_at_least_minutes);
  out.add(r["denied.no_liability"].alternate_departs_within_minutes);
  const alt = r["delay.alternate_or_refund"] as unknown as { alternate_within_minutes?: number; delay_minutes_over: number };
  out.add(alt.delay_minutes_over);
  if (alt.alternate_within_minutes) out.add(alt.alternate_within_minutes);
  return out;
}

export function checkLetter(i: CheckInput): CheckResult {
  const numberFailures: string[] = [];
  const quoteFailures: string[] = [];
  const citationFailures: string[] = [];
  const detailFailures: string[] = [];
  let numbersChecked = 0;
  let quotesChecked = 0;
  let citationsChecked = 0;

  const clauseTexts = Object.values(i.rules.clauses).map((c) => c.text);
  const reason = typeof i.facts.reason === "string" ? norm(i.facts.reason) : null;

  // ---- quotes: anything inside quotation marks --------------------------------
  const quoteRe = /“([^”]+)”|"([^"]+)"/g;
  let rest = i.text;
  for (const m of i.text.matchAll(quoteRe)) {
    const q = (m[1] ?? m[2])!;
    rest = rest.replace(m[0], " ");
    if (reason && norm(q) === reason) continue; // the airline's own words, as the passenger confirmed them
    quotesChecked += 1;
    if (!clauseTexts.some((t) => t.includes(q))) quoteFailures.push(`quote is not in the rules file: “${q}”`);
  }

  // ---- cited paragraph numbers ------------------------------------------------
  for (const m of rest.matchAll(/\bparas?\.?\s+(\d+(?:\.\d+)*(?:\s*(?:,|and|&)\s*\d+(?:\.\d+)*)*)/gi)) {
    for (const id of m[1]!.match(/\d+(?:\.\d+)*/g) ?? []) {
      citationsChecked += 1;
      if (!i.rules.clauses[id]) citationFailures.push(`paragraph ${id} is not in the rules file`);
    }
  }

  // ---- rupee amounts ----------------------------------------------------------
  const rupees = new Set<number>();
  for (const e of i.outcome.entitlements) {
    if (e.amount) {
      rupees.add(e.amount.inr);
      rupees.add(e.amount.tableInr);
      if (e.amount.fareCapInr !== null) rupees.add(e.amount.fareCapInr);
    }
  }
  if (typeof i.facts.baseFarePlusFuelInr === "number") rupees.add(i.facts.baseFarePlusFuelInr);
  for (const m of rest.matchAll(RUPEE)) {
    numbersChecked += 1;
    const v = Number((m[1] ?? m[2])!.replace(/,/g, ""));
    if (!rupees.has(v)) numberFailures.push(`amount ${m[0]} is not in the engine's outcome`);
  }

  // ---- percentages ------------------------------------------------------------
  const percents = new Set(i.rules.rules["denied.tiers"].tiers.map((t) => t.percent_of_fare_plus_fuel));
  for (const m of rest.matchAll(/(\d+(?:\.\d+)?)\s?%/g)) {
    numbersChecked += 1;
    if (!percents.has(Number(m[1]))) numberFailures.push(`percentage ${m[0]} is not in the rules file`);
  }

  // ---- durations --------------------------------------------------------------
  const minutes = allowedMinutes(i);
  const durRe = /(\d+)\s*(?:hours?|hrs?)(?:\s*(?:and\s*)?(\d+)\s*(?:minutes?|mins?))?|(\d+)\s*(?:minutes?|mins?)|(\d+)\s*(days?|weeks?)/gi;
  for (const m of rest.matchAll(durRe)) {
    numbersChecked += 1;
    let v: number;
    if (m[1] !== undefined) v = Number(m[1]) * 60 + (m[2] ? Number(m[2]) : 0);
    else if (m[3] !== undefined) v = Number(m[3]);
    else v = Number(m[4]) * (/^w/i.test(m[5]!) ? 7 : 1) * 1440;
    if (!minutes.has(v)) numberFailures.push(`duration "${m[0]}" is not in the engine's outcome`);
  }

  // ---- dates and times --------------------------------------------------------
  const walls = [i.facts.scheduledDeparture, i.facts.scheduledArrival, i.facts.toldAt, i.facts.delayedDeparture, i.facts.alternateDeparture, ...(i.allowedDates ?? [])]
    .map(wall)
    .filter((w): w is Wall => w !== null);
  const times = new Set(walls.map((w) => w.hhmm));
  const dates = walls.map((w) => ({ d: w.d, mo: w.mo, y: w.y }));
  for (const m of rest.matchAll(new RegExp(`\\b(\\d{1,2})\\s+(${MONTHS.join("|")})(?:\\s+(\\d{4}))?\\b`, "g"))) {
    numbersChecked += 1;
    const d = Number(m[1]);
    const mo = MONTHS.indexOf(m[2]!) + 1;
    const y = m[3] ? Number(m[3]) : undefined;
    if (!dates.some((x) => x.d === d && x.mo === mo && (y === undefined || x.y === y))) numberFailures.push(`date "${m[0]}" is not in the confirmed facts`);
  }
  for (const m of rest.matchAll(/\b([01]\d|2[0-3]):([0-5]\d)\b/g)) {
    numbersChecked += 1;
    if (!times.has(m[0])) numberFailures.push(`time ${m[0]} is not in the confirmed facts`);
  }

  // ---- flight, route, date match what was confirmed ---------------------------
  const flat = norm(i.text);
  if (i.facts.flightNumber && !flat.includes(norm(i.facts.flightNumber))) detailFailures.push(`flight number ${i.facts.flightNumber} is missing`);
  if (i.route?.from && !flat.includes(norm(i.route.from))) detailFailures.push(`origin ${i.route.from} is missing`);
  if (i.route?.to && !flat.includes(norm(i.route.to))) detailFailures.push(`destination ${i.route.to} is missing`);
  for (const t of i.requiredText ?? []) if (t && !i.text.includes(t)) detailFailures.push(`"${t}" is missing`);
  const dep = wall(i.facts.scheduledDeparture);
  if (dep && !flat.includes(norm(`${dep.d} ${MONTHS[dep.mo - 1]} ${dep.y}`))) detailFailures.push("the flight date is missing");

  // ---- promises the rules do not make -----------------------------------------
  const rulesWords = clauseTexts.join(" ").toLowerCase();
  const found = BANNED.filter((w) => new RegExp(`\\b${escapeRe(w)}\\b`, "i").test(i.text) && !new RegExp(`\\b${escapeRe(w)}\\b`).test(rulesWords));

  const ok = numberFailures.length === 0 && quoteFailures.length === 0 && citationFailures.length === 0 && detailFailures.length === 0 && found.length === 0;
  return {
    ok,
    numbers: { checked: numbersChecked, failures: numberFailures },
    quotes: { checked: quotesChecked, failures: quoteFailures },
    citations: { checked: citationsChecked, failures: citationFailures },
    details: { failures: detailFailures },
    banned: { found },
  };
}

/**
 * Character ranges of everything the checker traces: quoted passages, cited paragraphs,
 * rupee amounts, percentages, durations, dates and times. The claim screen underlines
 * these in green.
 */
export function tracedSpans(text: string): { start: number; end: number }[] {
  const spans: { start: number; end: number }[] = [];
  const push = (m: RegExpMatchArray, group = 0) => {
    const s = m[group]!;
    const start = group === 0 ? m.index! : m.index! + m[0].indexOf(s);
    spans.push({ start, end: start + s.length });
  };
  for (const m of text.matchAll(/“[^”]+”|"[^"]+"/g)) push(m);
  for (const m of text.matchAll(/\bparas?\.?\s+(\d+(?:\.\d+)*(?:\s*(?:,|and|&)\s*\d+(?:\.\d+)*)*)/gi)) push(m, 1);
  for (const m of text.matchAll(RUPEE)) push(m);
  for (const m of text.matchAll(/\d+(?:\.\d+)?\s?%/g)) push(m);
  for (const m of text.matchAll(/\d+\s*(?:hours?|hrs?)(?:\s*(?:and\s*)?\d+\s*(?:minutes?|mins?))?|\d+\s*(?:minutes?|mins?)|\d+\s*(?:days?|weeks?)/gi)) push(m);
  for (const m of text.matchAll(new RegExp(`\\b\\d{1,2}\\s+(?:${MONTHS.join("|")})(?:\\s+\\d{4})?\\b`, "g"))) push(m);
  for (const m of text.matchAll(/\b(?:[01]\d|2[0-3]):[0-5]\d\b/g)) push(m);
  // Merge overlaps, keeping the widest.
  spans.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: { start: number; end: number }[] = [];
  for (const s of spans) {
    const last = merged[merged.length - 1];
    if (last && s.start < last.end) last.end = Math.max(last.end, s.end);
    else merged.push({ ...s });
  }
  return merged;
}
