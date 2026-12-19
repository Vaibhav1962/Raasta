// Two counters for the /decide function, written as one CloudWatch Embedded Metric Format line per request.
//
// A counter may only count something from a closed list written here. Never a value a person typed, never an
// identifier, never a time or an amount. The line holds a metric name, one dimension name and one value from
// the list below, and the timestamp CloudWatch needs: no message text, reason, flight number, airline, date,
// fare, name, email, claim id, IP address, user agent or request body. emfLine() refuses any value that is not
// on a list, so a typo or a stray string cannot become a metric.

import type { Decision } from "../rules";

export const NAMESPACE = "Praapya";

/** What the engine said, in twelve words. Mapped from the decision by caseOf() and by nothing else. */
export const DECISION_CASES = [
  "cancel_informed", // cancelled, but told at least 24 hours ahead: no cash
  "cancel_cash_owed", // cancelled late, cause not outside the airline's control: cash is owed
  "cancel_cash_conditional", // cancelled late, cause unclear: cash is owed unless the cause turns out to be outside its control
  "cancel_no_cash_outside_control", // cancelled late, cause outside its control: no cash
  "cancel_no_cash_no_contact", // cancelled late, no contact details given to the airline: no cash
  "delay_open", // delayed and something is owed or may be owed
  "delay_not_yet", // delayed, nothing owed yet, or nothing owed
  "delay_excused", // delayed, cause outside the airline's control
  "denied_cash", // denied boarding, compensation owed or conditional
  "denied_no_liability", // denied boarding, an alternate within the hour
  "denied_not_overbooked", // denied boarding, not because the flight was oversold
  "rejected", // the engine said what is missing or unusable
] as const;
export type DecisionCase = (typeof DECISION_CASES)[number];

/** Why /decide answered 400 or 413. */
export const BAD_REQUEST_KINDS = ["bad_json", "too_big", "unknown_field", "wrong_type", "too_long", "missing_required"] as const;
export type BadRequestKind = (typeof BAD_REQUEST_KINDS)[number];

export type MetricEvent = { name: "Decisions"; dimension: "Case"; value: DecisionCase } | { name: "BadRequests"; dimension: "Kind"; value: BadRequestKind };

/** One word for a decision. A total function: every decision gets a value from DECISION_CASES. */
export function caseOf(d: Decision): DecisionCase {
  if (d.status === "rejected") return "rejected";
  const cash = d.entitlements.find((e) => e.kind === "cash_compensation");
  if (d.event === "cancellation") {
    if (d.derived.informedPer331) return "cancel_informed";
    if (cash?.status === "conditional") return "cancel_cash_conditional";
    if (cash?.status === "owed") return "cancel_cash_owed";
    if (cash?.ruleId === "cancel.no_cash.no_contact") return "cancel_no_cash_no_contact";
    return "cancel_no_cash_outside_control";
  }
  if (d.event === "delay") {
    if (d.entitlements.some((e) => e.ruleId === "delay.excused")) return "delay_excused";
    return d.entitlements.some((e) => e.status === "owed" || e.status === "conditional") ? "delay_open" : "delay_not_yet";
  }
  if (cash?.ruleId === "denied.no_liability") return "denied_no_liability";
  if (cash?.reasons.includes("not_denied_due_to_overbooking")) return "denied_not_overbooked";
  return "denied_cash";
}

const allowed: Record<MetricEvent["name"], readonly string[]> = { Decisions: DECISION_CASES, BadRequests: BAD_REQUEST_KINDS };

/** The EMF line for one count of one thing, or null if the value is not on the closed list. */
export function emfLine(m: MetricEvent, now: Date = new Date()): string | null {
  if (!allowed[m.name]?.includes(m.value)) return null;
  return JSON.stringify({
    _aws: { Timestamp: now.getTime(), CloudWatchMetrics: [{ Namespace: NAMESPACE, Dimensions: [[m.dimension]], Metrics: [{ Name: m.name, Unit: "Count" }] }] },
    [m.dimension]: m.value,
    [m.name]: 1,
  });
}

/** Writes the line to the function's own log group, where CloudWatch reads it. */
export function recordMetric(m: MetricEvent): void {
  const line = emfLine(m);
  if (line) console.log(line);
}
