// The two tiers at the top of the result, and the lines around them. Everything here is read from the engine's outcome
// and the rules file; the strings only carry the wording. Nothing here changes an entitlement, an amount or a condition.

import type { Entitlement, Outcome, RulesFile } from "../../../rules";
import type { Strings } from "../strings/en";
import { conditionText, type ResultView, type RowView } from "./describe";
import { fill } from "./format";

const OPEN = new Set(["owed", "conditional"]);
const EXTRAORDINARY = "unless_extraordinary_circumstances";

export interface TierRow {
  row: RowView;
  /** Conditions other than the reason one, in words ("if you had already reported for the flight"). The reason condition is said once, for the tier. */
  condition?: string;
}

export interface Tiers {
  /** Owed whatever the reason. */
  certain: TierRow[];
  /** Depends on something: the reason, or what the passenger did. */
  possible: TierRow[];
  /** One line: the reason from the message and whether the rules classify it. Set when something in `possible` depends on the reason. */
  reasonLine: string | null;
}

/** `mealsStep`: the airport steps already say meals while waiting, so the tiers leave that line out (each fact appears once). */
export function tiersOf(o: Outcome, view: ResultView, s: Strings, mealsStep = false): Tiers {
  const certain: TierRow[] = [];
  const possible: TierRow[] = [];
  let dependsOnReason = false;
  o.entitlements.forEach((e: Entitlement, i) => {
    const row = view.rows[i]!;
    if (mealsStep && (e.kind === "airport_facilities" || e.kind === "meals")) return;
    if (e.status === "owed") certain.push({ row });
    else if (e.status === "conditional") {
      const rest = e.conditions.filter((c) => c !== EXTRAORDINARY);
      if (rest.length < e.conditions.length) dependsOnReason = true;
      possible.push({ row, ...(rest.length ? { condition: fill(s.result.owedIf, { conditions: conditionText(rest, s) }) } : {}) });
    }
  });
  let reasonLine: string | null = null;
  if (dependsOnReason) {
    const given = o.derived.cause.reasonGiven;
    const first = o.entitlements[0];
    const reason = typeof first?.facts.reason === "string" ? first.facts.reason.trim() : "";
    reasonLine = given && reason ? fill(s.result.tiers.reasonGiven, { reason }) : s.result.tiers.reasonNone;
  }
  return { certain, possible, reasonLine };
}

/** The open cash entitlement of a cancellation under 3.3.2 (the airline gives another flight, or a refund and the cash). Null otherwise. */
export function eitherOr(o: Outcome): Entitlement | null {
  if (o.event !== "cancellation") return null;
  return o.entitlements.find((e) => e.kind === "cash_compensation" && OPEN.has(e.status) && e.withFullRefund === true && e.clauses.some((c) => c.id === "3.3.2")) ?? null;
}

/**
 * The words of 3.3.2 the either/or block quotes: two stretches of the clause, each found in it word for word, joined
 * by an ellipsis. Throws if the clause no longer says this, so the block can never quote words that are not there.
 */
export const EITHER_OR_PARTS = ["either provide alternate flight", "or provide compensation in addition to the full refund"] as const;
export function eitherOrQuote(rules: RulesFile): string {
  const text = rules.clauses["3.3.2"]?.text ?? "";
  for (const p of EITHER_OR_PARTS) if (!text.includes(p)) throw new Error(`3.3.2 does not contain: ${p}`);
  return EITHER_OR_PARTS.join(" … ");
}

/** 3.3.3 is satisfied: the passenger said contact details were given, and cash is open. Then the page says so once. */
export function contactSatisfied(o: Outcome, contactGiven: boolean | undefined): boolean {
  return o.event === "cancellation" && contactGiven === true && o.entitlements.some((e) => e.kind === "cash_compensation" && OPEN.has(e.status));
}

/** The cash entitlement to show a fare box for: an open cash amount from a cancellation or a denied boarding. */
export function fareBoxFor(o: Outcome): Entitlement | null {
  return o.entitlements.find((e) => e.kind === "cash_compensation" && OPEN.has(e.status) && e.amount) ?? null;
}
