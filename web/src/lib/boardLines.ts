import type { Strings } from "../strings/en";
import type { ResultView } from "./describe";

export type BoardLine = string | { text: string; dim?: boolean };

/**
 * What a departures board says about an outcome, from the same view the pass uses. A conditional
 * amount always has its condition on the line above it, in the short form of the same condition.
 */
export function boardLines(view: ResultView): BoardLine[] {
  const condition: BoardLine[] = (view.passConditionShort ?? []).map((text) => ({ text, dim: true }));
  if (view.passAmount) return [...condition, view.passAmount];
  return [view.stillOwed ?? view.passTitle, ...condition];
}

/**
 * What the pass puts on split-flap tiles: the status word and the amount, nothing else. Everything in words (the
 * condition, the refund note, what is still owed) is set as plain text beneath, in full, by the pass itself.
 */
export function passTiles(view: ResultView, s: Strings): string[] {
  // A conditional or refund-plus answer never reads just "CONDITIONAL": it says what it is. Cash on top of a full refund
  // is "REFUND +" over the amount; cash that depends on something is "POSSIBLE" over the amount.
  const p = s.result.pass;
  const word = view.tone === "owed" && view.passNote && view.passAmount ? p.refundPlus : view.passStatus === "conditional" ? p.possible : p.status[view.passStatus];
  return [word, ...(view.passAmount ? [view.passAmount] : [])];
}
