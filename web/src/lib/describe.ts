// Turns an engine outcome into the words and numbers on the result screen.
// Every rupee amount, duration and clause number comes from the outcome or the rules
// file; the strings only carry the wording. A conditional entitlement is never shown
// without its condition: the pass puts the condition directly above the amount.

import type { Entitlement, EntitlementKind, Outcome, RulesFile } from "../../../rules";
import type { Strings } from "../strings/en";
import { fill, fmtDuration, fmtRupees, type Lang } from "./format";

export interface Limits {
  /** Notice at or above which a cancellation counts as informed (minutes). */
  noticeLimit: number;
  /** Alternate-flight window for a long delay (minutes). */
  altWindow: number;
  /** Denied boarding: alternate flight within this means no compensation (minutes). */
  oneHour: number;
}

export function limitsFrom(rules: RulesFile): Limits {
  const alt = rules.rules["delay.alternate_or_refund"] as unknown as { alternate_within_minutes: number };
  return {
    noticeLimit: rules.rules["cancel.notice"].informed_up_to_minutes,
    altWindow: alt.alternate_within_minutes,
    oneHour: rules.rules["denied.no_liability"].alternate_departs_within_minutes,
  };
}

export interface RowView {
  kind: EntitlementKind;
  ruleId: string;
  title: string;
  status: Entitlement["status"];
  statusLine: string;
  cite: string;
}

export interface ResultView {
  tone: "owed" | "none";
  passTitle: string;
  /** Conditional wording, shown directly above the amount. */
  passCondition?: string;
  passAmount?: string;
  passNote?: string;
  /** The honest-case sentence for a cancellation that pays no cash. */
  noCashNote?: string;
  /** What that answer rests on: the reason the airline gave, in the airline's own words. */
  noCashBasis?: string;
  /** On the grey pass: the thing that is still owed (the refund or another flight). */
  stillOwed?: string;
  rows: RowView[];
  why: string[];
  allClausesVerified: boolean;
}

const OPEN = new Set(["owed", "conditional"]);

/** The extraordinary-circumstances condition always comes first. */
export function orderedConditions(codes: string[]): string[] {
  const first = "airline_cannot_show_extraordinary_circumstances";
  return [...codes].sort((a, b) => Number(b === first) - Number(a === first));
}

export function conditionText(codes: string[], s: Strings): string {
  const table = s.result.conditions as Record<string, string>;
  return orderedConditions(codes).map((c) => table[c] ?? c).join(s.result.joinConditions);
}

function reasonText(codes: string[], s: Strings, lang: Lang, lim: Limits): string {
  const table = s.result.reasons as Record<string, string>;
  return codes
    .map((c) => fill(table[c] ?? c, { limit: fmtDuration(lim.noticeLimit, lang), hour: fmtDuration(lim.oneHour, lang) }))
    .join("; ");
}

function titleFor(e: Entitlement, s: Strings, lang: Lang, lim: Limits): string {
  const t = s.result.titles;
  switch (e.kind) {
    case "refund_or_alternate":
      if (e.ruleId === "delay.alternate_or_refund") return fill(t.delayRefund, { window: fmtDuration(lim.altWindow, lang) });
      if (e.ruleId === "denied.tiers") return t.deniedRefund;
      return t.cancelRefund;
    case "cash_compensation":
      return t.cash;
    case "meals":
      return t.meals;
    case "hotel":
      return t.hotel;
    case "airport_facilities":
      return t.facilities;
  }
}

function statusLine(e: Entitlement, s: Strings, lang: Lang, lim: Limits): string {
  const r = s.result;
  switch (e.status) {
    case "owed":
      return r.owedNow;
    case "conditional":
      return fill(r.owedIf, { conditions: conditionText(e.conditions, s) });
    case "not_owed":
      return fill(r.notOwed, { reason: reasonText(e.reasons, s, lang, lim) });
    case "not_yet": {
      const d = fmtDuration(e.threshold?.delayMinutes ?? 0, lang);
      return fill(e.threshold?.inclusive ? r.notYetAt : r.notYetOver, { duration: d });
    }
    case "not_promised":
      return r.notPromised;
  }
}

const cite = (e: Entitlement, s: Strings) => fill(s.result.cite, { ids: e.clauses.map((c) => c.id).join(", ") });

function whyLines(o: Outcome, s: Strings, lang: Lang, lim: Limits, rules: RulesFile): string[] {
  const w = s.result.why;
  const d = o.derived;
  const out: string[] = [];
  const first = o.entitlements[0];
  const reason = typeof first?.facts.reason === "string" ? first.facts.reason : null;
  const cause = d.cause;
  const cash = o.entitlements.find((e) => e.kind === "cash_compensation" && e.amount);

  if (o.event === "cancellation") {
    if (d.toldAfterDeparture) out.push(w.toldAfter);
    else {
      out.push(fill(w.told, { notice: fmtDuration(d.effectiveNoticeMinutes ?? 0, lang) }));
      out.push(fill(d.informedPer331 ? w.atLeast : w.lessThan, { limit: fmtDuration(lim.noticeLimit, lang) }));
    }
    if (!d.informedPer331) {
      if (cause.class === "outside_control" && reason) out.push(fill(w.causeOutside, { reason }));
      else if (cause.class === "unclear") out.push(reason ? fill(w.causeUnclear, { reason }) : w.causeNone);
    }
    if (cash?.amount && d.blockMinutes !== undefined) {
      out.push(fill(w.block, { block: fmtDuration(d.blockMinutes, lang), amount: fmtRupees(cash.amount.tableInr) }));
      out.push(cash.amount.fareCapInr !== null ? fill(w.fareCap, { amount: fmtRupees(cash.amount.tableInr) }) : w.fareAdd);
    }
  } else if (o.event === "delay") {
    out.push(fill(w.delay, { delay: fmtDuration(d.delayMinutes ?? 0, lang) }));
    const meals = o.entitlements.find((e) => e.kind === "meals");
    if (meals?.threshold) out.push(fill(w.mealsFrom, { duration: fmtDuration(meals.threshold.delayMinutes, lang) }));
    if (cause.class === "outside_control" && reason) out.push(fill(w.causeOutside, { reason }));
    else if (cause.class === "unclear") out.push(reason ? fill(w.causeUnclearFacilities, { reason }) : w.causeNoneFacilities);
  } else {
    const off = d.alternateOffsetMinutes;
    out.push(off === null || off === undefined ? w.noAlt : fill(w.altOffset, { offset: fmtDuration(Math.max(0, off), lang) }));
    if (cash?.amount && cash.tierId) {
      const tiers = rules.rules["denied.tiers"].tiers;
      const tier = tiers.find((t) => t.id === cash.tierId);
      if (tier) out.push(fill(w.deniedFormula, { percent: tier.percent_of_fare_plus_fuel, amount: fmtRupees(cash.amount.tableInr) }));
      if (cash.amount.fareCapInr === null) out.push(w.fareAdd);
    }
  }
  return out;
}

export function describeOutcome(o: Outcome, lang: Lang, s: Strings, rules: RulesFile): ResultView {
  const lim = limitsFrom(rules);
  const r = s.result;
  const rows: RowView[] = o.entitlements.map((e) => ({
    kind: e.kind,
    ruleId: e.ruleId,
    title: titleFor(e, s, lang, lim),
    status: e.status,
    statusLine: statusLine(e, s, lang, lim),
    cite: cite(e, s),
  }));

  const cashE = o.entitlements.find((e) => e.kind === "cash_compensation");
  const cash = cashE && OPEN.has(cashE.status) && cashE.amount ? cashE : undefined;
  const firstOpen = o.entitlements.find((e) => OPEN.has(e.status));
  const allClausesVerified = o.entitlements.every((e) => e.clauses.every((c) => c.verified));

  let view: Omit<ResultView, "rows" | "why" | "allClausesVerified">;
  if (cash?.amount) {
    view = {
      tone: "owed",
      passTitle: r.pass.compensation,
      ...(cash.status === "conditional" ? { passCondition: fill(r.owedIf, { conditions: conditionText(cash.conditions, s) }) } : {}),
      passAmount: fill(cash.amount.upTo ? r.pass.upTo : r.pass.exact, { amount: fmtRupees(cash.amount.inr) }),
      ...(cash.withFullRefund ? { passNote: r.pass.withRefund } : {}),
    };
  } else if (cashE) {
    // Cash was the question and the answer is no: the grey pass, said plainly. The refund
    // or another flight, if owed, is listed below it.
    view = { tone: "none", passTitle: r.pass.noCash };
    const refund = o.entitlements.find((e) => e.kind === "refund_or_alternate" && e.status === "owed");
    if (refund) view.stillOwed = titleFor(refund, s, lang, lim);
    if (cashE.reasons.includes("cause_outside_airline_control")) {
      const weather = o.derived.cause.matched.some((m) => m.basis === "meteorological conditions");
      view.noCashNote = weather ? r.weather : r.outsideOther;
      const given = typeof cashE.facts.reason === "string" ? cashE.facts.reason : "";
      if (given) view.noCashBasis = fill(r.basedOnReason, { reason: given });
    } else {
      view.passNote = fill(r.notOwed, { reason: reasonText(cashE.reasons, s, lang, lim) });
    }
  } else if (firstOpen) {
    view = {
      tone: "owed",
      passTitle: titleFor(firstOpen, s, lang, lim),
      ...(firstOpen.status === "conditional" ? { passCondition: fill(r.owedIf, { conditions: conditionText(firstOpen.conditions, s) }) } : {}),
    };
  } else {
    view = { tone: "none", passTitle: r.pass.nothingYet };
  }

  return { ...view, rows, why: whyLines(o, s, lang, lim, rules), allClausesVerified };
}
