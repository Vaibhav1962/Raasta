// The confirm form: what the passenger sees and edits, and how it becomes the facts the
// rules engine takes. The engine itself says what is missing or unusable, so the screen
// can never disagree with it about what is required.

import { decide, defaultRules, type Decision, type EventType, type Facts } from "../../../rules";
import { isDomesticRoute, airportForCode } from "./iata";
import { routeIsInternational, scopeOf } from "./scope";
import { localToIso } from "./format";
import { reasonForEngine } from "./reasonGloss";
import type { ParsedMessage } from "./parseMessage";

export type Tri = "" | "yes" | "no";
export type TriUnsure = "" | "yes" | "no" | "unsure";
export type AltChoice = "" | "none" | "taken";

export interface Form {
  event: EventType | "";
  airline: string;
  flightNumber: string;
  from: string;
  to: string;
  /** datetime-local values: "2026-12-18T06:00". */
  dep: string;
  arr: string;
  told: string;
  reason: string;
  contact: Tri;
  fare: string;
  delayed: string;
  checkedIn: Tri;
  domestic: Tri;
  oversold: TriUnsure;
  alt: AltChoice;
  altAt: string;
}

export type FormKey = keyof Form;
export type Source = "message" | "entered";
export type Sources = Partial<Record<FormKey, Source>>;

export const emptyForm: Form = {
  event: "",
  airline: "",
  flightNumber: "",
  from: "",
  to: "",
  dep: "",
  arr: "",
  told: "",
  reason: "",
  contact: "",
  fare: "",
  delayed: "",
  checkedIn: "",
  domestic: "",
  oversold: "",
  alt: "",
  altAt: "",
};

const pad = (n: number) => String(n).padStart(2, "0");

/** Wall-clock arithmetic on "YYYY-MM-DDTHH:MM". */
export function addMinutesLocal(local: string, minutes: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return "";
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])) + minutes * 60_000;
  const d = new Date(t);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

const cityOrCode = (code: string) => airportForCode(code)?.city ?? code;

/** Prefills the form from what the parser found. Every prefilled field is tagged "message". */
export function formFromParsed(p: ParsedMessage): { form: Form; sources: Sources } {
  const form: Form = { ...emptyForm };
  const sources: Sources = {};
  const set = <K extends FormKey>(key: K, value: Form[K]) => {
    form[key] = value;
    sources[key] = "message";
  };

  if (p.event) set("event", p.event.value);
  if (p.airline) set("airline", p.airline.value);
  if (p.flightNumber) set("flightNumber", p.flightNumber.value);
  if (p.from) set("from", cityOrCode(p.from.value));
  if (p.to) set("to", cityOrCode(p.to.value));
  if (p.reason) set("reason", p.reason.value);

  const date = p.date ? `${p.date.value.y}-${pad(p.date.value.m)}-${pad(p.date.value.d)}` : "";
  if (date && p.time) set("dep", `${date}T${p.time.value}`);

  if (form.dep && p.newTime) {
    let nd = `${date}T${p.newTime.value}`;
    if (nd <= form.dep) nd = addMinutesLocal(nd, 24 * 60); // a new time earlier on the clock means the next day
    set("delayed", nd);
  } else if (form.dep && p.delayMinutes) {
    set("delayed", addMinutesLocal(form.dep, p.delayMinutes.value));
  }

  if (p.from && p.to) {
    const dom = isDomesticRoute(p.from.value, p.to.value);
    if (dom !== undefined) set("domestic", dom ? "yes" : "no");
  }
  return { form, sources };
}

const tri = (v: Tri | TriUnsure): boolean | undefined => (v === "yes" ? true : v === "no" ? false : undefined);

function parseFare(text: string): number | undefined {
  const t = text.replace(/₹|rs\.?|inr|,|\s/gi, "");
  if (t === "") return undefined;
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : Number.NaN;
}

/** The facts the engine takes. Anything the passenger has not given stays undefined. */
export function formToFacts(f: Form): Facts {
  const facts: Facts = {
    event: (f.event || undefined) as EventType,
    airline: f.airline.trim(),
    flightNumber: f.flightNumber.trim(),
    // Hindi and Hinglish reasons get the English phrase they stand for beside them (lib/reasonGloss.ts); the engine and its lists are unchanged.
    reason: reasonForEngine(f.reason) || null,
  };
  const dep = localToIso(f.dep);
  const arr = localToIso(f.arr);
  if (dep) facts.scheduledDeparture = dep;
  if (arr) facts.scheduledArrival = arr;
  const fare = parseFare(f.fare);
  if (fare !== undefined) facts.baseFarePlusFuelInr = fare;

  if (f.event === "cancellation") {
    const told = localToIso(f.told);
    if (told) facts.toldAt = told;
    const contact = tri(f.contact);
    if (contact !== undefined) facts.contactGiven = contact;
  } else if (f.event === "delay") {
    const delayed = localToIso(f.delayed);
    if (delayed) facts.delayedDeparture = delayed;
    const checked = tri(f.checkedIn);
    if (checked !== undefined) facts.checkedInOnTime = checked;
    // 3.4.2 is for domestic flights only: when the route says a flight is international (or both ends are in India), the engine is told so, whatever the form's answer says.
    const intl = routeIsInternational(f);
    const dom = intl !== undefined ? !intl : tri(f.domestic);
    if (dom !== undefined) facts.domestic = dom;
  } else if (f.event === "denied_boarding") {
    if (f.alt === "none") facts.alternateDeparture = null;
    else if (f.alt === "taken") {
      const alt = localToIso(f.altAt);
      if (alt) facts.alternateDeparture = alt;
    }
    const over = tri(f.oversold);
    if (over !== undefined) facts.deniedDueToOverbooking = over;
  }
  return facts;
}

/** The field name a refusal for scope carries (see lib/scope.ts). It is not a form field. */
export const SCOPE_FIELD = "scope";

/**
 * Facts and the engine's decision for a form. A route with neither end in India never reaches the engine: the answer is a
 * refusal that names the scope, so no screen can show an amount for it. Any airline is in scope (Praapya's reading of CAR 1.1, 1.2, 1.7).
 */
export function evaluate(form: Form): { facts: Facts; decision: Decision } {
  const facts = formToFacts(form);
  if (!scopeOf(form).inScope) {
    return { facts, decision: { status: "rejected", rulesVersion: defaultRules._meta.rules_version, missing: [], invalid: [{ field: SCOPE_FIELD, reason: "outside what the rules file covers" }] } };
  }
  return { facts, decision: decide(facts, defaultRules) };
}

const ENGINE_TO_FORM: Record<string, FormKey> = {
  event: "event",
  airline: "airline",
  flightNumber: "flightNumber",
  scheduledDeparture: "dep",
  scheduledArrival: "arr",
  toldAt: "told",
  contactGiven: "contact",
  delayedDeparture: "delayed",
  domestic: "domestic",
  baseFarePlusFuelInr: "fare",
};

/** Which screen fields the engine says are missing, and which hold something unusable. */
export function problems(decision: Decision, form: Form): { missing: Set<FormKey>; invalid: Map<FormKey, string> } {
  const missing = new Set<FormKey>();
  const invalid = new Map<FormKey, string>();
  if (decision.status !== "rejected") return { missing, invalid };
  const keyFor = (field: string): FormKey => {
    if (field === "alternateDeparture") return form.alt === "taken" ? "altAt" : "alt";
    return ENGINE_TO_FORM[field] ?? "event";
  };
  for (const field of decision.missing) missing.add(keyFor(field));
  for (const inv of decision.invalid) if (inv.field !== SCOPE_FIELD) invalid.set(keyFor(inv.field), inv.field);
  return { missing, invalid };
}
