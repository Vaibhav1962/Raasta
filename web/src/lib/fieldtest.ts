// The field test: real airline messages run through the same pipeline a passenger goes
// through (parse, confirm, decide, letter, checker), each stage compared with what a person
// says is correct. The point is honest numbers, including what it got wrong.

import { defaultRules, type Decision, type EventType } from "../../../rules";
import { evaluate, formFromParsed, type Form, type Sources } from "./form";
import { airportForCode } from "./iata";
import { parseMessage, type ParsedMessage } from "./parseMessage";
import { buildLetter, check, type LetterInput } from "./letter";
import { buildCard } from "./card";

export interface FieldContext {
  arrival?: string;
  told?: string;
  contact?: "yes" | "no";
  checkedIn?: "yes" | "no";
  domestic?: "yes" | "no";
  delayedDeparture?: string;
  /** "none", or the alternate flight's departure. */
  alternate?: string;
  oversold?: "yes" | "no" | "unsure";
  fare?: number;
}

export interface Expected {
  refund?: string;
  cash?: { status: string; inr?: number; upTo?: boolean };
  meals?: string;
  hotel?: string;
}

export interface FieldMessage {
  id: string;
  /** The airline, as the person who sent the message knows it. */
  airline: string;
  /** The day the message was received, "YYYY-MM-DD". */
  received_on: string;
  message: string;
  /** What the message cannot say, confirmed by the passenger. */
  context: FieldContext;
  /** What the message actually says, read by a person. */
  truth: { event: EventType; flightNumber: string; date: string; time: string; reason: string | null; from?: string; to?: string };
  /** What the passenger should be told, decided by a person from the CAR text. */
  expected: Expected;
  /** true when the message was written for the test and is not a real one. The log says so, in every table. */
  invented?: boolean;
  /** "English", "Hinglish" or "Hindi": how the message is written. Only for the log. */
  language?: string;
  /** The owner confirms names, phone numbers, emails and PNRs have been removed. */
  reviewed_for_privacy: boolean;
  /** Exact strings the privacy screen flagged that the owner has looked at and cleared. */
  scrub_ignore?: string[];
  notes?: string;
}

export type FieldStatus = "ok" | "wrong" | "missing" | "invented" | "n/a";
export const PARSER_FIELDS = ["airline", "event", "flightNumber", "date", "time", "reason", "route"] as const;
export type ParserField = (typeof PARSER_FIELDS)[number];

export interface FieldResult {
  id: string;
  airline: string;
  invented: boolean;
  language: string;
  event: EventType;
  parser: Record<ParserField, FieldStatus>;
  /** Fields the passenger would have had to fix or add by hand after the parser. */
  corrections: ParserField[];
  engine: "match" | "mismatch" | "rejected";
  mismatches: string[];
  rejection?: string[];
  letterOk: boolean | null;
  cardOk: boolean | null;
  notes?: string;
}

const norm = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim().toLowerCase();
const flat = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, "").toUpperCase();

function judge(found: string | undefined, truth: string | null | undefined, same: (a: string, b: string) => boolean): FieldStatus {
  const hasTruth = truth !== null && truth !== undefined && truth !== "";
  if (!hasTruth) return found === undefined || found === "" ? "ok" : "invented";
  if (found === undefined || found === "") return "missing";
  return same(found, truth!) ? "ok" : "wrong";
}

export function judgeParser(m: FieldMessage, p: ParsedMessage): Record<ParserField, FieldStatus> {
  const t = m.truth;
  const date = p.date ? `${p.date.value.y}-${String(p.date.value.m).padStart(2, "0")}-${String(p.date.value.d).padStart(2, "0")}` : undefined;
  const routeTruth = t.from && t.to ? `${t.from}-${t.to}` : null;
  const routeFound = p.from && p.to ? `${p.from.value}-${p.to.value}` : undefined;
  return {
    airline: judge(p.airline?.value, m.airline, (a, b) => norm(a) === norm(b)),
    event: judge(p.event?.value, t.event, (a, b) => a === b),
    flightNumber: judge(p.flightNumber?.value, t.flightNumber, (a, b) => flat(a) === flat(b)),
    date: judge(date, t.date, (a, b) => a === b),
    time: judge(p.time?.value, t.time, (a, b) => a === b),
    reason: judge(p.reason?.value, t.reason, (a, b) => norm(a) === norm(b)),
    route: routeTruth === null && routeFound === undefined ? "n/a" : judge(routeFound, routeTruth, (a, b) => a === b),
  };
}

const city = (code: string) => airportForCode(code)?.city ?? code;

/** What the passenger does after the parser: fix what is wrong, add what is missing. */
function correct(form: Form, sources: Sources, m: FieldMessage, status: Record<ParserField, FieldStatus>): ParserField[] {
  const fixed: ParserField[] = [];
  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    form[key] = value;
    sources[key] = "entered";
  };
  for (const f of PARSER_FIELDS) {
    const s = status[f];
    if (s === "ok" || s === "n/a") continue;
    fixed.push(f);
    switch (f) {
      case "airline":
        set("airline", m.airline);
        break;
      case "event":
        set("event", m.truth.event);
        break;
      case "flightNumber":
        set("flightNumber", m.truth.flightNumber);
        break;
      case "date":
      case "time":
        set("dep", `${m.truth.date}T${m.truth.time}`);
        break;
      case "reason":
        set("reason", m.truth.reason ?? "");
        break;
      case "route":
        set("from", m.truth.from ? city(m.truth.from) : "");
        set("to", m.truth.to ? city(m.truth.to) : "");
        break;
    }
  }
  return fixed;
}

function applyContext(form: Form, sources: Sources, c: FieldContext) {
  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    form[key] = value;
    sources[key] = "entered";
  };
  if (c.arrival) set("arr", c.arrival);
  if (form.event === "cancellation") {
    if (c.told) set("told", c.told);
    if (c.contact) set("contact", c.contact);
  } else if (form.event === "delay") {
    if (c.delayedDeparture && !form.delayed) set("delayed", c.delayedDeparture);
    if (c.checkedIn) set("checkedIn", c.checkedIn);
    if (c.domestic && !form.domestic) set("domestic", c.domestic);
  } else if (form.event === "denied_boarding") {
    if (c.alternate === "none") set("alt", "none");
    else if (c.alternate) {
      set("alt", "taken");
      set("altAt", c.alternate);
    }
    if (c.oversold) set("oversold", c.oversold);
  }
  if (c.fare !== undefined) set("fare", String(c.fare));
}

/** Differences between the engine's answer and what a person says it should be. */
export function compareExpected(decision: Decision, expected: Expected): string[] {
  if (decision.status !== "ok") return ["the engine rejected the facts"];
  const out: string[] = [];
  const get = (kind: string) => decision.entitlements.find((e) => e.kind === kind);
  const want = (label: string, kind: string, status: string | undefined) => {
    if (status === undefined) return;
    const got = get(kind)?.status ?? "absent";
    if (got !== status) out.push(`${label}: expected ${status}, got ${got}`);
  };
  want("refund", "refund_or_alternate", expected.refund);
  want("meals", "meals", expected.meals);
  want("hotel", "hotel", expected.hotel);
  if (expected.cash) {
    const cash = get("cash_compensation");
    if ((cash?.status ?? "absent") !== expected.cash.status) out.push(`cash: expected ${expected.cash.status}, got ${cash?.status ?? "absent"}`);
    else if (expected.cash.inr !== undefined && cash?.amount) {
      if (cash.amount.inr !== expected.cash.inr) out.push(`cash amount: expected ${expected.cash.inr}, got ${cash.amount.inr}`);
      if (expected.cash.upTo !== undefined && cash.amount.upTo !== expected.cash.upTo) out.push(`cash "up to": expected ${expected.cash.upTo}, got ${cash.amount.upTo}`);
    }
  }
  return out;
}

export function runFieldCase(m: FieldMessage): FieldResult {
  const [y, mo, d] = m.received_on.split("-").map(Number) as [number, number, number];
  const parsed = parseMessage(m.message, { y, m: mo, d });
  const parser = judgeParser(m, parsed);
  const { form, sources } = formFromParsed(parsed);
  const corrections = correct(form, sources, m, parser);
  applyContext(form, sources, m.context);
  const { facts, decision } = evaluate(form);

  const base: FieldResult = {
    id: m.id,
    airline: m.airline,
    invented: m.invented === true,
    language: m.language ?? "English",
    event: m.truth.event,
    parser,
    corrections,
    engine: "rejected",
    mismatches: [],
    letterOk: null,
    cardOk: null,
    ...(m.notes ? { notes: m.notes } : {}),
  };
  if (decision.status !== "ok") return { ...base, rejection: [...decision.missing, ...decision.invalid.map((i) => i.field)] };

  const mismatches = compareExpected(decision, m.expected);
  const input: LetterInput = { outcome: decision, facts, rules: defaultRules, airline: form.airline, from: form.from, to: form.to, name: "Field test" };
  let letterOk: boolean | null = null;
  let cardOk: boolean | null = null;
  try {
    letterOk = check(input, buildLetter(input)).ok;
  } catch {
    letterOk = false;
  }
  try {
    buildCard(decision, form.flightNumber, defaultRules);
    cardOk = true;
  } catch {
    cardOk = false;
  }
  return { ...base, engine: mismatches.length ? "mismatch" : "match", mismatches, letterOk, cardOk };
}

export interface Summary {
  total: number;
  byAirline: Record<string, number>;
  byEvent: Record<string, number>;
  byLanguage: Record<string, number>;
  invented: number;
  field: Record<ParserField, { ok: number; of: number }>;
  readWithoutHelp: number;
  engineMatch: number;
  engineMismatch: number;
  engineRejected: number;
  letterOk: number;
  letterOf: number;
  cardOk: number;
}

export function summarise(rs: FieldResult[]): Summary {
  const field = Object.fromEntries(PARSER_FIELDS.map((f) => [f, { ok: 0, of: 0 }])) as Summary["field"];
  const byAirline: Record<string, number> = {};
  const byEvent: Record<string, number> = {};
  const byLanguage: Record<string, number> = {};
  for (const r of rs) {
    byLanguage[r.language] = (byLanguage[r.language] ?? 0) + 1;
    byAirline[r.airline] = (byAirline[r.airline] ?? 0) + 1;
    byEvent[r.event] = (byEvent[r.event] ?? 0) + 1;
    for (const f of PARSER_FIELDS) {
      if (r.parser[f] === "n/a") continue;
      field[f].of += 1;
      if (r.parser[f] === "ok") field[f].ok += 1;
    }
  }
  return {
    total: rs.length,
    byAirline,
    byEvent,
    byLanguage,
    invented: rs.filter((r) => r.invented).length,
    field,
    readWithoutHelp: rs.filter((r) => r.corrections.length === 0).length,
    engineMatch: rs.filter((r) => r.engine === "match").length,
    engineMismatch: rs.filter((r) => r.engine === "mismatch").length,
    engineRejected: rs.filter((r) => r.engine === "rejected").length,
    letterOk: rs.filter((r) => r.letterOk === true).length,
    letterOf: rs.filter((r) => r.letterOk !== null).length,
    cardOk: rs.filter((r) => r.cardOk === true).length,
  };
}

const pct = (a: number, b: number) => (b === 0 ? "n/a" : `${Math.round((a / b) * 100)}%`);

export function renderLog(rs: FieldResult[]): string {
  const s = summarise(rs);
  const L: string[] = [];
  L.push("# Field test log", "");
  const inventedCount = rs.filter((r) => r.invented).length;
  L.push("Airline messages, with names, phone numbers and PNRs removed, run through the same pipeline a passenger goes through: pattern parser (no model), the confirm step, the rules engine, the letter and its checker. Each stage is compared with what a person says is correct. Written by `npm run fieldtest`; do not edit by hand.", "");
  if (inventedCount > 0)
    L.push(`**${inventedCount === rs.length ? "Every message in this run is INVENTED" : `${inventedCount} of ${rs.length} messages are INVENTED`}.** They were written for the test, in the shape of the airlines' messages, and are marked \`invented\` in the table below. They show what the parser can and cannot read; they are not evidence of how any airline really writes, so the rates here say nothing about real messages.`, "");
  L.push(`**Provider that read the messages: pattern parser, \`MODEL_PROVIDER=none\`. No model was involved.**`, "");
  if (rs.length === 0) return [...L, "No messages yet.", ""].join("\n");

  L.push("## Numbers", "");
  L.push(`- Messages: ${s.total} (${Object.entries(s.byAirline).map(([k, v]) => `${k} ${v}`).join(", ")}; ${Object.entries(s.byEvent).map(([k, v]) => `${k.replace("_", " ")} ${v}`).join(", ")})`);
  L.push(`- Languages: ${Object.entries(s.byLanguage).map(([k, v]) => `${k} ${v}`).join(", ")}`);
  L.push(`- Read completely with no help from the passenger: ${s.readWithoutHelp} of ${s.total} (${pct(s.readWithoutHelp, s.total)})`);
  L.push(`- Rules engine agreed with the person's answer, after the passenger fixed what the parser missed: ${s.engineMatch} of ${s.total} (${pct(s.engineMatch, s.total)}); disagreed ${s.engineMismatch}; rejected ${s.engineRejected}`);
  L.push(`- Claim letter passed its own checker: ${s.letterOk} of ${s.letterOf}`, "");
  L.push("### What the parser read right, by field", "", "| Field | Right | Of | Rate |", "| --- | ---: | ---: | ---: |");
  for (const f of PARSER_FIELDS) L.push(`| ${f} | ${s.field[f].ok} | ${s.field[f].of} | ${pct(s.field[f].ok, s.field[f].of)} |`);
  // The misses, field by field: which message, and whether the value was wrong, missing or made up.
  L.push("", "### Misses per field", "");
  let any = false;
  for (const f of PARSER_FIELDS) {
    const misses = rs.filter((r) => r.parser[f] !== "ok" && r.parser[f] !== "n/a");
    if (misses.length === 0) continue;
    any = true;
    L.push(`- **${f}** (${misses.length} of ${rs.filter((r) => r.parser[f] !== "n/a").length}): ${misses.map((r) => `${r.id} ${r.parser[f]}`).join(", ")}`);
  }
  if (!any) L.push("None: every field of every message was read right.");
  // By language, so a gap in Hinglish or Hindi shows next to English.
  L.push("", "| Language | Messages | Read with no help | Fields wrong, missing or invented |", "| --- | ---: | ---: | ---: |");
  for (const lang of Object.keys(s.byLanguage)) {
    const own = rs.filter((r) => r.language === lang);
    const misses = own.reduce((n, r) => n + PARSER_FIELDS.filter((f) => r.parser[f] !== "ok" && r.parser[f] !== "n/a").length, 0);
    L.push(`| ${lang} | ${own.length} | ${own.filter((r) => r.corrections.length === 0).length} | ${misses} |`);
  }
  L.push("", "## Message by message", "", "| ID | Airline | Event | Parser (wrong, missing or invented) | Fixed by hand | Engine | Letter |", "| --- | --- | --- | --- | --- | --- | --- |");
  for (const r of rs) {
    const bad = PARSER_FIELDS.filter((f) => r.parser[f] !== "ok" && r.parser[f] !== "n/a").map((f) => `${f}: ${r.parser[f]}`);
    const engine = r.engine === "match" ? "match" : r.engine === "rejected" ? `rejected (${(r.rejection ?? []).join(", ")})` : `MISMATCH: ${r.mismatches.join("; ")}`;
    L.push(`| ${r.id}${r.invented ? " (invented)" : ""} | ${r.airline} | ${r.event.replace("_", " ")} | ${bad.join("; ") || "all right"} | ${r.corrections.join(", ") || "none"} | ${engine} | ${r.letterOk === null ? "n/a" : r.letterOk ? "pass" : "FAIL"} |`);
  }
  const wrong = rs.filter((r) => r.engine !== "match" || r.letterOk === false || r.cardOk === false);
  L.push("", "## What it got wrong", "");
  if (wrong.length === 0) L.push("Nothing in the engine, letter or card. See the parser table above for what the passenger had to fix.");
  for (const r of wrong) L.push(`- **${r.id}** (${r.airline}, ${r.event.replace("_", " ")}): ${r.engine !== "match" ? r.mismatches.join("; ") || `rejected: ${(r.rejection ?? []).join(", ")}` : ""}${r.letterOk === false ? " Letter failed its checker." : ""}${r.cardOk === false ? " Card could not be built." : ""}${r.notes ? ` Note: ${r.notes}` : ""}`);
  const notes = rs.filter((r) => r.notes && !wrong.includes(r));
  if (notes.length) {
    L.push("", "## Notes", "");
    for (const r of notes) L.push(`- **${r.id}**: ${r.notes}`);
  }
  return [...L, ""].join("\n");
}

// ---- privacy screen: this repo is public -------------------------------------------

const GENERIC_GREETING = /^(customer|passenger|guest|traveller|traveler|sir|madam|sir\/madam|valued|team|all)$/i;

/** Things in a message that look like personal data. Heuristics: the owner still reviews. */
export function scrubProblems(text: string): string[] {
  const found: string[] = [];
  // Indian mobile numbers, with or without +91 and with or without a space or dash in the middle.
  for (const m of text.matchAll(/(?<![\d+])(?:\+?91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/g)) found.push(m[0]);
  for (const m of text.matchAll(/[\w.+-]+@[\w-]+\.[\w.-]+/g)) found.push(m[0]);
  for (const m of text.matchAll(/\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{6}\b/g)) {
    if (/^[A-Z0-9]{2}\d{1,4}$/.test(m[0])) continue; // a flight number such as 6E2134
    found.push(m[0]);
  }
  for (const m of text.matchAll(/\bDear\s+([A-Z][a-z]+)/g)) if (!GENERIC_GREETING.test(m[1]!)) found.push(m[0]);
  for (const m of text.matchAll(/\b(?:Mr|Ms|Mrs|Miss|Shri|Smt)\.?\s+[A-Z][a-z]+/g)) found.push(m[0]);
  return [...new Set(found)];
}

export function validateMessages(ms: FieldMessage[]): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  const datetime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
  for (const m of ms) {
    const at = (msg: string) => errors.push(`${m.id ?? "(no id)"}: ${msg}`);
    if (!m.id) at("missing id");
    if (ids.has(m.id)) at("duplicate id");
    ids.add(m.id);
    for (const k of ["airline", "received_on", "message"] as const) if (!m[k]) at(`missing ${k}`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(m.received_on ?? "")) at("received_on must be YYYY-MM-DD");
    if (!m.truth?.event || !m.truth.flightNumber || !m.truth.date || !m.truth.time) at("truth needs event, flightNumber, date and time");
    if (m.truth && !("reason" in m.truth)) at("truth.reason must be given, as null when the message gives none");
    if (!m.expected || Object.keys(m.expected).length === 0) at("expected must say what the passenger should be told");
    for (const k of ["arrival", "told", "delayedDeparture"] as const) {
      const v = m.context?.[k];
      if (v !== undefined && !datetime.test(v)) at(`context.${k} must be YYYY-MM-DDTHH:MM`);
    }
    if (m.reviewed_for_privacy !== true) at("reviewed_for_privacy must be true: remove names, phone numbers, emails and PNRs first");
    const ignore = new Set(m.scrub_ignore ?? []);
    for (const p of scrubProblems(m.message ?? "")) if (!ignore.has(p)) at(`looks like personal data: "${p}" (remove it, or list it in scrub_ignore after checking)`);
  }
  return errors;
}
