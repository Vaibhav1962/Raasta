// The "Do this now" section at the top of the result. Which steps show is decided here from the engine's
// outcome, never from the wording: nothing is offered that the outcome does not support.

import type { Outcome } from "../../../rules";
import type { ResultView } from "./describe";
import { canAskReason } from "./reasonRequest";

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
