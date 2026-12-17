// Tap-to-prove. Every line on the result can open the exact clause behind it. This module decides which
// clauses and which words to underline; it never supplies text to show. What is shown is always the clause
// text from the rules file, cut into marked and unmarked pieces. The marks are search keys, and a test checks
// that each one really occurs in the clause it points at.

import type { Entitlement, Outcome, RulesFile } from "../../../rules";
import { quoteFor } from "./quotes";

export interface ProofSpec {
  clauseIds: string[];
  /** Words to underline: each is found in the cited clauses' text, case-insensitively. */
  marks: string[];
}

/** Short search keys for words in the CAR that a line rests on. */
export const KEY = {
  informedTwoWeeks: "at least two weeks before the scheduled time of departure",
  informedWindow: "less than two weeks before and up to 24 hours of the scheduled time of departure",
  notInformed: "Passengers who have not been informed as per the provisions contained in Para 3.3.1",
  extraordinary: "extraordinary circumstance(s) beyond the control of the airline",
  otherCauses: "any other causes that are beyond the control of the airline",
  noCompensationExtra: "No such compensation shall be payable to any of the affected passengers in case the cancellations occur due to extraordinary circumstances",
  delayExcused: "shall not be obliged to adhere to Para 3.8 if the delay is caused due to extra ordinary circumstances",
  noContact: "No financial compensation shall be payable to passengers who have not provided adequate contact information",
  checkedIn: "if the passenger has checked in on time",
  domestic: "When domestic flight is expected to be delayed for more than 6 hrs",
  alternateOrRefund: "either an alternate flight within a period of 6 hours or full refund of ticket",
  hotelWindow: "When total delay is more than 24 hrs from the published scheduled time of departure or more than 6 hrs for flights scheduled to depart between 2000 and 0300 hrs",
  noLiability: "the airline shall not be liable for any compensation in case alternate flight is arranged that is scheduled to depart within one hour of the original schedule departure time of the initial reservation",
  overbooked: "are more than the number of seats available",
  reportedOriginal: "in the event they have already reported for their original flight",
  waitingAlternate: "whilst they are waiting for the alternate flight",
  waitingAlternateNoContact: "required to wait at the airport for the alternate flights",
  electsAlternate: "who elect to travel to their destination on an alternate flight",
  whicheverIsLess: "booked one-way basic fare plus airline fuel charge, whichever is less",
  againstWill: "to passengers against their will",
} as const;

// ---- small readers of the rules file -------------------------------------------------------------

/** The text of list item "a)", "b)" or "c)" of a clause, without its marker. */
function lineOf(rules: RulesFile, clauseId: string, letter: string): string | undefined {
  return rules.clauses[clauseId]?.text.split("\n").find((l) => l.startsWith(`${letter}) `))?.slice(3);
}

/** The list item for a tier such as "3.3.2(c)". */
function tierLine(rules: RulesFile, tierId: string | undefined): string | undefined {
  const m = tierId?.match(/^(\d\.\d\.\d)\(([a-z])\)$/);
  return m ? lineOf(rules, m[1]!, m[2]!) : undefined;
}

/** The 3.4.1 list item (a, b or c) that applies, from the meals threshold the engine used. */
function bandLine(o: Outcome, rules: RulesFile): string | undefined {
  const meals = o.entitlements.find((e) => e.kind === "meals");
  if (!meals?.threshold) return undefined;
  const i = rules.rules["delay.meals"].bands.findIndex((b) => b.delay_minutes_at_least === meals.threshold!.delayMinutes);
  return i < 0 ? undefined : lineOf(rules, "3.4.1", "abc"[i]!);
}

const unique = <T,>(xs: T[]) => [...new Set(xs)];

/** The first of several wordings that really occurs in one of the cited clauses (3.3.2 and 3.3.3 say the same thing differently). */
function firstIn(rules: RulesFile, ids: string[], phrases: string[]): string | undefined {
  return phrases.find((ph) => ids.some((id) => rules.clauses[id]?.text.toLowerCase().includes(ph.toLowerCase())));
}
const spec = (clauseIds: string[], marks: (string | undefined)[]): ProofSpec => ({ clauseIds: unique(clauseIds), marks: unique(marks.filter((m): m is string => !!m)) });

const causeBasis = (o: Outcome) => o.derived.cause.matched.map((m) => m.basis);
const causeClauses = (o: Outcome) => unique(o.derived.cause.matched.flatMap((m) => m.clauses));

// ---- the lines of "What applies" -----------------------------------------------------------------

export function rowProof(e: Entitlement, o: Outcome, rules: RulesFile): ProofSpec {
  const cashOpen = o.entitlements.some((x) => x.kind === "cash_compensation" && ["owed", "conditional"].includes(x.status));
  const quote = quoteFor(e, rules, cashOpen);
  const marks: (string | undefined)[] = [quote?.text, tierLine(rules, e.tierId)];
  const isCancellation = o.event === "cancellation";
  // The clauses the engine cites, plus the clause the quoted words come from, plus the CAR's own words for the cause.
  const ids = e.clauses.map((c) => c.id);
  if (quote) ids.push(quote.clauseId);
  if (e.reasons.includes("cause_outside_airline_control")) ids.push(...causeClauses(o));

  for (const r of e.reasons) {
    if (r === "informed_in_time") marks.push(KEY.informedWindow, KEY.informedTwoWeeks);
    if (r === "cause_outside_airline_control") marks.push(isCancellation ? KEY.noCompensationExtra : KEY.delayExcused, ...causeBasis(o));
    if (r === "no_contact_information") marks.push(KEY.noContact);
    if (r === "alternate_within_one_hour") marks.push(KEY.noLiability);
    if (r === "not_checked_in_on_time") marks.push(KEY.checkedIn);
    if (r === "not_a_domestic_flight") marks.push(KEY.domestic);
    if (r === "not_denied_due_to_overbooking") marks.push(KEY.overbooked);
    if (r === "car_silent_on_cancellation_facilities") marks.push(KEY.noCompensationExtra);
    if (r === "delay_below_threshold") {
      if (e.kind === "meals") marks.push(bandLine(o, rules));
      if (e.kind === "hotel") marks.push(KEY.hotelWindow);
      if (e.kind === "refund_or_alternate") marks.push(KEY.alternateOrRefund);
    }
  }
  for (const c of e.conditions) {
    if (c === "airline_cannot_show_extraordinary_circumstances") marks.push(KEY.extraordinary);
    if (c === "checked_in_on_time") marks.push(KEY.checkedIn);
    if (c === "denied_due_to_overbooking") marks.push(KEY.overbooked);
    if (c === "reported_for_original_flight") marks.push(KEY.reportedOriginal);
    if (c === "waiting_for_alternate_flight") marks.push(firstIn(rules, ids, [KEY.waitingAlternate, KEY.waitingAlternateNoContact]));
    if (c === "elects_alternate_flight") marks.push(KEY.electsAlternate);
  }
  if (e.status === "owed" || e.status === "conditional") {
    if (e.kind === "meals") marks.push(bandLine(o, rules));
    if (e.kind === "hotel") marks.push(KEY.hotelWindow);
    if (e.ruleId === "delay.alternate_or_refund") marks.push(KEY.domestic, KEY.alternateOrRefund);
  }
  return spec(ids, marks);
}

// ---- the lines of "Why" --------------------------------------------------------------------------

export const whyProof = {
  /** "You were told X before departure": the notice windows. */
  notice: (): ProofSpec => spec(["3.3.1"], [KEY.informedTwoWeeks, KEY.informedWindow]),
  /** "That is less than 24 hours" or "told after departure": not informed as 3.3.1 requires. */
  notInformed: (): ProofSpec => spec(["3.3.2"], [KEY.notInformed]),
  /** "That is 24 hours or more": informed within 3.3.1. */
  informed: (): ProofSpec => spec(["3.3.1"], [KEY.informedWindow, KEY.informedTwoWeeks]),
  /** The stated reason is of a kind the CAR puts outside the airline's control. */
  causeOutside: (o: Outcome): ProofSpec =>
    o.event === "delay"
      ? spec(["3.4.4", ...causeClauses(o)], [KEY.delayExcused, ...causeBasis(o)])
      : spec(["3.3.4", ...causeClauses(o)], [KEY.noCompensationExtra, ...causeBasis(o)]),
  /** The CAR does not say whether the reason counts: the test it does give. */
  causeUnclear: (o: Outcome): ProofSpec =>
    o.event === "delay" ? spec(["3.4.4", "1.4", "1.5"], [KEY.delayExcused, KEY.extraordinary, KEY.otherCauses]) : spec(["1.4", "1.5"], [KEY.extraordinary, KEY.otherCauses]),
  /** "The flight is X long, so the limit is Y": the tier. */
  tier: (cash: Entitlement, rules: RulesFile): ProofSpec => spec([cash.tierId?.split("(")[0] ?? "3.3.2"], [tierLine(rules, cash.tierId)]),
  /** "Cash is the lower of Y and your base fare plus fuel". */
  fareCap: (cash: Entitlement, rules: RulesFile): ProofSpec => {
    const clause = cash.tierId?.split("(")[0] ?? "3.3.2";
    // 3.3.2 says "whichever is less"; denied boarding (3.2.2) says "subject to maximum", so its tier line is the proof.
    return spec([clause], [clause === "3.3.2" ? KEY.whicheverIsLess : tierLine(rules, cash.tierId)]);
  },
  /** The delay and when meals start: the 3.4.1 band. */
  band: (o: Outcome, rules: RulesFile): ProofSpec => spec(["3.4.1"], [bandLine(o, rules)]),
  /** Denied boarding: the one-hour rule and the tier line for the alternate flight taken. */
  denied: (o: Outcome, rules: RulesFile): ProofSpec => {
    const cash = o.entitlements.find((e) => e.kind === "cash_compensation");
    return spec(["3.2.2"], [KEY.noLiability, tierLine(rules, cash?.tierId)]);
  },
  /** The percentage formula: the tier line. */
  deniedFormula: (cash: Entitlement, rules: RulesFile): ProofSpec => spec(["3.2.2"], [tierLine(rules, cash.tierId)]),
};

// ---- turning a proof into text to show -----------------------------------------------------------

export interface Piece {
  text: string;
  marked: boolean;
}

export interface ProofClause {
  id: string;
  section: string | null;
  /** The clause text from the rules file, in pieces; the marked pieces are underlined. */
  pieces: Piece[];
  sourceUrl: string;
  checkedDate: string;
  verified: boolean;
  needsManualCheck: boolean;
}

/** Cuts text into pieces, marking every occurrence of every mark (case-insensitive, overlaps merged). The pieces always add back up to the original text. */
export function markPieces(text: string, marks: string[]): Piece[] {
  const lower = text.toLowerCase();
  const ranges: [number, number][] = [];
  for (const m of marks) {
    const needle = m.toLowerCase();
    if (!needle) continue;
    for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, at + needle.length)) ranges.push([at, at + needle.length]);
  }
  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged: [number, number][] = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([...r]);
  }
  const out: Piece[] = [];
  let pos = 0;
  for (const [a, b] of merged) {
    if (a > pos) out.push({ text: text.slice(pos, a), marked: false });
    out.push({ text: text.slice(a, b), marked: true });
    pos = b;
  }
  if (pos < text.length) out.push({ text: text.slice(pos), marked: false });
  return out;
}

export function renderProof(p: ProofSpec, rules: RulesFile): ProofClause[] {
  return p.clauseIds.map((id) => {
    const c = rules.clauses[id];
    if (!c) throw new Error(`rules file has no clause ${id}`);
    return {
      id,
      section: c.section,
      pieces: markPieces(c.text, p.marks),
      sourceUrl: c.source_url,
      checkedDate: c.checked_date,
      verified: c.verified,
      needsManualCheck: c.needs_manual_check === true,
    };
  });
}

/** Marks that do not occur in any cited clause. Empty when the proof is sound. */
export function missingMarks(p: ProofSpec, rules: RulesFile): string[] {
  const texts = p.clauseIds.map((id) => rules.clauses[id]?.text.toLowerCase() ?? "");
  return p.marks.filter((m) => !texts.some((t) => t.includes(m.toLowerCase())));
}
