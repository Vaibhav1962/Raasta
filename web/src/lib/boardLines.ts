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
