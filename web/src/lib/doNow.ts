// The "Do this now" section at the top of the result. Which steps show is decided here from the engine's
// outcome, never from the wording: nothing is offered that the outcome does not support.

import type { Outcome, RulesFile } from "../../../rules";
import type { ResultView } from "./describe";
import { canAskReason, REASON_CLAUSE } from "./reasonRequest";

const OPEN = new Set(["owed", "conditional"]);

export type DoNowStep =
  /** Take the airline's own offer. `title` and `cite` are the "What applies" row for the same entitlement. */
  | { id: "refund"; title: string; cite: string }
  /** Show the counter card. */
  | { id: "card" }
  /** Ask the airline for the reason in writing: opens a short checked message. */
  | { id: "reason" };

export function doNowSteps(o: Outcome, view: ResultView): DoNowStep[] {
  const steps: DoNowStep[] = [];
  const refund = view.rows.find((r) => r.kind === "refund_or_alternate" && OPEN.has(r.status));
  if (refund) steps.push({ id: "refund", title: refund.title, cite: refund.cite });
  if (o.entitlements.some((e) => OPEN.has(e.status))) steps.push({ id: "card" });
  if (canAskReason(o)) steps.push({ id: "reason" });
  return steps;
}

/** The clause each step quotes or names that is not already one of the outcome's own clauses. */
/** What each step rests on: the refund and the reason message are rights in the CAR; showing the card is Raasta's own advice. */
export const STEP_KIND: Record<DoNowStep["id"], import("./claimKind").ClaimKind> = { refund: "rule", card: "suggestion", reason: "rule" };

export const STEP_CLAUSES: Partial<Record<DoNowStep["id"], string[]>> = { reason: [REASON_CLAUSE] };

/** True when every clause behind these steps is marked verified in the rules file. */
export function stepClausesVerified(steps: DoNowStep[], rules: RulesFile): boolean {
  return steps.every((st) => (STEP_CLAUSES[st.id] ?? []).every((id) => rules.clauses[id]?.verified === true));
}
