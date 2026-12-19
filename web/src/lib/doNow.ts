// "At the airport now" at the top of the result: at most three steps. Which steps show is decided here from the
// engine's outcome, never from the wording: nothing is offered that the outcome does not support. Each one is
// phrased as what a paragraph says, or as an option the passenger has.

import type { Outcome, RulesFile } from "../../../rules";
import type { ResultView } from "./describe";
import { canAskReasonInWriting, REASON_CLAUSE } from "./reasonRequest";

const OPEN = new Set(["owed", "conditional"]);
const EXCUSE = new Set(["1.4", "1.5", "3.4.4"]);

export type DoNowStep =
  /** Ask for the reason in writing (3.10.3). `card` is true when the counter card has something to show. */
  | { id: "reason"; card: boolean }
  /** Compensation is cash or bank transfer unless the passenger signs for vouchers (3.7.1). */
  | { id: "vouchers" }
  /** Meals while waiting. `clauses` are the paragraphs behind it ("3.8.1" is shown as 3.8.1(a)); `conditional` is true when it depends on having reported. */
  | { id: "meals"; clauses: string[]; conditional: boolean };

export function doNowSteps(o: Outcome, _view?: ResultView): DoNowStep[] {
  const steps: DoNowStep[] = [];
  const anyOpen = o.entitlements.some((e) => OPEN.has(e.status));
  if (canAskReasonInWriting(o)) steps.push({ id: "reason", card: anyOpen });
  if (o.entitlements.some((e) => e.kind === "cash_compensation" && OPEN.has(e.status))) steps.push({ id: "vouchers" });
  const i = o.entitlements.findIndex((e) => (e.kind === "airport_facilities" || e.kind === "meals") && OPEN.has(e.status));
  if (i >= 0) steps.push({ id: "meals", clauses: o.entitlements[i]!.clauses.map((c) => c.id).filter((id) => !EXCUSE.has(id)).map((id) => (id === "3.8.1" ? "3.8.1(a)" : id)), conditional: o.entitlements[i]!.status === "conditional" });
  return steps;
}

/** What each step rests on: all three are paragraphs of the CAR. */
export const STEP_KIND: Record<DoNowStep["id"], import("./claimKind").ClaimKind> = { reason: "rule", vouchers: "rule", meals: "rule" };

/** The clauses each step quotes or names. */
export const STEP_CLAUSES: Record<DoNowStep["id"], string[]> = { reason: [REASON_CLAUSE], vouchers: ["3.7.1"], meals: ["3.8.1"] };

/** True when every clause behind these steps is marked verified in the rules file. */
export function stepClausesVerified(steps: DoNowStep[], rules: RulesFile): boolean {
  return steps.every((st) => STEP_CLAUSES[st.id].every((id) => rules.clauses[id]?.verified === true));
}
