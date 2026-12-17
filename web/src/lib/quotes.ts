// Exact quotes from the rules file. A quote is always a contiguous piece of a clause's
// stored text, found by marker, never typed here and never written by a model. The claim
// letter and the counter card both take their quotes from this one place, and the checker
// confirms them against the clause text again.

import type { Entitlement, RulesFile } from "../../../rules";

type Pick = { clause: string; line: string } | { clause: string; from: string; to: string };

/** Which piece of which clause stands behind each entitlement. Markers are words in the clause, not amounts. */
function pickFor(e: Entitlement, cashOpen: boolean): Pick | null {
  const ids = e.clauses.map((c) => c.id);
  const tier = e.tierId?.match(/^(3\.\d\.\d)\(([a-z])\)$/);
  switch (e.kind) {
    case "cash_compensation":
      return tier ? { clause: tier[1]!, line: `${tier[2]})` } : null;
    case "refund_or_alternate":
      if (e.ruleId === "delay.alternate_or_refund") return { clause: "3.4.2", from: "airlines shall offer an option", to: "to the passenger." };
      if (e.ruleId === "denied.tiers" && tier) return { clause: tier[1]!, line: `${tier[2]})` };
      if (ids.includes("3.3.3")) return { clause: "3.3.3", from: "the airlines will either refund", to: "choice of the passengers." };
      // 3.3.2 talks about compensation, so it is quoted only when compensation is in play.
      if (ids.includes("3.3.2") && cashOpen) return { clause: "3.3.2", from: "either provide alternate flight", to: "full refund of air ticket" };
      return { clause: "3.3.1", from: "arrange alternate flight/refund", to: "acceptable to the passenger." };
    case "meals":
    case "airport_facilities":
      return { clause: "3.8.1", line: "a)" };
    case "hotel":
      return { clause: "3.8.1", line: "b)" };
  }
}

export interface Quote {
  clauseId: string;
  text: string;
}

/** cashOpen: the outcome has compensation that is owed or conditional. */
export function quoteFor(e: Entitlement, rules: RulesFile, cashOpen = false): Quote | null {
  const pick = pickFor(e, cashOpen);
  if (!pick) return null;
  const clause = rules.clauses[pick.clause];
  if (!clause) throw new Error(`rules file has no clause ${pick.clause}`);
  if ("line" in pick) {
    const line = clause.text.split("\n").find((l) => l.startsWith(`${pick.line} `));
    if (!line) throw new Error(`clause ${pick.clause} has no line ${pick.line}`);
    return { clauseId: pick.clause, text: line.slice(pick.line.length + 1) };
  }
  const start = clause.text.indexOf(pick.from);
  const endMarker = start < 0 ? -1 : clause.text.indexOf(pick.to, start);
  if (start < 0 || endMarker < 0) throw new Error(`clause ${pick.clause} no longer contains the quoted words`);
  return { clauseId: pick.clause, text: clause.text.slice(start, endMarker + pick.to.length) };
}

/** A contiguous piece of one clause, from a marker to a marker (both included). */
export function quoteBetween(rules: RulesFile, clauseId: string, from: string, to: string): Quote {
  const clause = rules.clauses[clauseId];
  if (!clause) throw new Error(`rules file has no clause ${clauseId}`);
  const start = clause.text.indexOf(from);
  const end = start < 0 ? -1 : clause.text.indexOf(to, start);
  if (start < 0 || end < 0) throw new Error(`clause ${clauseId} no longer contains the quoted words`);
  return { clauseId, text: clause.text.slice(start, end + to.length) };
}
