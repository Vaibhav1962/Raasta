// Turns an engine outcome into the words and numbers on the result screen.
// Every rupee amount, duration and clause number comes from the outcome or the rules
// file; the strings only carry the wording. A conditional entitlement is never shown
// without its condition: the pass puts the condition directly above the amount.

import type { Entitlement, EntitlementKind, Outcome, RulesFile } from "../../../rules";
import type { Strings } from "../strings/en";
import { fill, fmtDuration, fmtRupees, type Lang } from "./format";
import type { ClaimKind } from "./claimKind";
import { rowProof, whyProof, type ProofSpec } from "./prove";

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
  /** The clauses and words behind this line, for tap-to-prove. */
  proof: ProofSpec;
}

/** One line of "What would change this": what the engine says once the delay passes a threshold. */
export interface ChangeItem {
  when: string;
  title: string;
  statusLine: string;
  cite: string;
}

export interface ResultView {
  tone: "owed" | "none";
  /**
   * The status word for the pass's tiles, from the engine's own status for what the pass is about: owed, or owed
   * on a condition; or, on the grey pass, that cash is not owed, or that nothing is owed yet.
   */
  passStatus: "owed" | "conditional" | "no_cash" | "nothing_yet";
  passTitle: string;
  /** Conditional wording, shown directly above the amount. */
  passCondition?: string;
  /** The same condition(s) in a few words each, for a departures board. One entry per condition. */
  passConditionShort?: string[];
  /** The clause(s) the pass rests on, as "CAR 3.3.2", and the tier within it ("3.3.2(c)") when it is a cash tier. */
  passCite?: string;
  passTierId?: string;
  passAmount?: string;
  /** The amount is a cap ("up to"): no fare was given, so the exact amount is not known. */
  passCap?: boolean;
  passNote?: string;
  /** The honest-case sentence for a cancellation that pays no cash. */
  noCashNote?: string;
  /** What that answer rests on: the reason the airline gave, in the airline's own words. */
  noCashBasis?: string;
  /** On the grey pass: the thing that is still owed (the refund or another flight). */
  stillOwed?: string;
  rows: RowView[];
  /** Only for a delay that owes nothing yet, and only when the caller passed the longer-delay outcomes. */
  changes: ChangeItem[];
  why: string[];
  /** One proof per line of `why`, in the same order. */
  whyProofs: ProofSpec[];
  /** What each line of `why` rests on, in the same order (lib/claimKind.ts). */
  whyKinds: ClaimKind[];
  allClausesVerified: boolean;
}

const OPEN = new Set(["owed", "conditional"]);

/** The extraordinary-circumstances condition always comes first. */
export function orderedConditions(codes: string[]): string[] {
  const first = "unless_extraordinary_circumstances";
  return [...codes].sort((a, b) => Number(b === first) - Number(a === first));
}

export function conditionShort(codes: string[], s: Strings): string[] {
  const table = s.result.conditionsShort as Record<string, string>;
  return orderedConditions(codes).map((c) => table[c] ?? c);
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

interface WhyItem {
  text: string;
  proof: ProofSpec;
  kind: ClaimKind;
}

function whyLines(o: Outcome, s: Strings, lang: Lang, lim: Limits, rules: RulesFile): WhyItem[] {
  const w = s.result.why;
  const d = o.derived;
  const out: WhyItem[] = [];
  const add = (text: string, proof: ProofSpec, kind: ClaimKind) => out.push({ text, proof, kind });
  const first = o.entitlements[0];
  const reason = typeof first?.facts.reason === "string" ? first.facts.reason : null;
  const cause = d.cause;
  const cash = o.entitlements.find((e) => e.kind === "cash_compensation" && e.amount);

  if (o.event === "cancellation") {
    if (d.toldAfterDeparture) add(w.toldAfter, whyProof.notInformed(), "message");
    else {
      add(fill(w.told, { notice: fmtDuration(d.effectiveNoticeMinutes ?? 0, lang) }), whyProof.notice(), "message");
      add(fill(d.informedPer331 ? w.atLeast : w.lessThan, { limit: fmtDuration(lim.noticeLimit, lang) }), d.informedPer331 ? whyProof.informed() : whyProof.notInformed(), "rule");
    }
    if (!d.informedPer331) {
      if (cause.class === "outside_control" && reason) add(fill(w.causeOutside, { reason }), whyProof.causeOutside(o), "rule");
      else if (cause.class === "unclear") add(reason ? fill(w.causeUnclear, { reason }) : w.causeNone, whyProof.causeUnclear(o), "not_covered");
    }
    if (cash?.amount && d.blockMinutes !== undefined) {
      add(fill(w.block, { block: fmtDuration(d.blockMinutes, lang), amount: fmtRupees(cash.amount.tableInr) }), whyProof.tier(cash, rules), "rule");
      add(cash.amount.fareCapInr !== null ? fill(w.fareCap, { amount: fmtRupees(cash.amount.tableInr) }) : w.fareAdd, whyProof.fareCap(cash, rules), "rule");
    }
  } else if (o.event === "delay") {
    add(fill(w.delay, { delay: fmtDuration(d.delayMinutes ?? 0, lang) }), whyProof.band(o, rules), "message");
    const meals = o.entitlements.find((e) => e.kind === "meals");
    if (meals?.threshold) add(fill(w.mealsFrom, { duration: fmtDuration(meals.threshold.delayMinutes, lang) }), whyProof.band(o, rules), "rule");
    if (cause.class === "outside_control" && reason) add(fill(w.causeOutside, { reason }), whyProof.causeOutside(o), "rule");
    else if (cause.class === "unclear") add(reason ? fill(w.causeUnclearFacilities, { reason }) : w.causeNoneFacilities, whyProof.causeUnclear(o), "not_covered");
  } else {
    const off = d.alternateOffsetMinutes;
    add(off === null || off === undefined ? w.noAlt : fill(w.altOffset, { offset: fmtDuration(Math.max(0, off), lang) }), whyProof.denied(o, rules), "message");
    if (cash?.amount && cash.tierId) {
      const tier = rules.rules["denied.tiers"].tiers.find((t) => t.id === cash.tierId);
      if (tier) add(fill(w.deniedFormula, { percent: tier.percent_of_fare_plus_fuel, amount: fmtRupees(cash.amount.tableInr) }), whyProof.deniedFormula(cash, rules), "rule");
      if (cash.amount.fareCapInr === null) add(w.fareAdd, whyProof.fareCap(cash, rules), "rule");
    }
  }
  return out;
}

/**
 * `later`: for each "not yet" entitlement, how the engine decides it once the delay passes its threshold
 * (lib/later.ts). Where that is "not owed" the row says so now, instead of promising that it unlocks.
 */
export function describeOutcome(o: Outcome, lang: Lang, s: Strings, rules: RulesFile, later?: Map<string, Entitlement>): ResultView {
  const lim = limitsFrom(rules);
  const r = s.result;
  const rows: RowView[] = o.entitlements.map((e) => {
    const l = later?.get(e.kind);
    if (e.status === "not_yet" && l?.status === "not_owed") {
      const duration = fmtDuration(e.threshold?.delayMinutes ?? 0, lang);
      return {
        kind: e.kind,
        ruleId: e.ruleId,
        title: titleFor(e, s, lang, lim),
        status: "not_owed" as const,
        statusLine: fill(e.threshold?.inclusive ? r.notOwedLaterAt : r.notOwedLaterOver, { duration, reason: reasonText(l.reasons, s, lang, lim) }),
        cite: cite(l, s),
        proof: rowProof(l, o, rules),
      };
    }
    return {
      kind: e.kind,
      ruleId: e.ruleId,
      title: titleFor(e, s, lang, lim),
      status: e.status,
      statusLine: statusLine(e, s, lang, lim),
      cite: cite(e, s),
      proof: rowProof(e, o, rules),
    };
  });
  const changes: ChangeItem[] = [];
  for (const e of o.entitlements) {
    const l = later?.get(e.kind);
    if (e.status !== "not_yet" || !e.threshold || !l) continue;
    changes.push({
      when: fill(e.threshold.inclusive ? r.changes.whenAt : r.changes.whenOver, { duration: fmtDuration(e.threshold.delayMinutes, lang) }),
      title: titleFor(e, s, lang, lim),
      statusLine: statusLine(l, s, lang, lim),
      cite: cite(l, s),
    });
  }
  const whyItems = whyLines(o, s, lang, lim, rules);

  const cashE = o.entitlements.find((e) => e.kind === "cash_compensation");
  const cash = cashE && OPEN.has(cashE.status) && cashE.amount ? cashE : undefined;
  const firstOpen = o.entitlements.find((e) => OPEN.has(e.status));
  const allClausesVerified = o.entitlements.every((e) => e.clauses.every((c) => c.verified));

  let view: Omit<ResultView, "rows" | "changes" | "why" | "whyProofs" | "whyKinds" | "allClausesVerified">;
  if (cash?.amount) {
    view = {
      tone: "owed",
      passStatus: cash.status === "conditional" ? "conditional" : "owed",
      passTitle: r.pass.compensation,
      ...(cash.status === "conditional"
        ? { passCondition: fill(r.owedIf, { conditions: conditionText(cash.conditions, s) }), passConditionShort: conditionShort(cash.conditions, s) }
        : {}),
      passAmount: fill(cash.amount.upTo ? r.pass.upTo : r.pass.exact, { amount: fmtRupees(cash.amount.inr) }),
      ...(cash.amount.upTo ? { passCap: true } : {}),
      passCite: cite(cash, s),
      ...(cash.tierId ? { passTierId: cash.tierId } : {}),
      ...(cash.withFullRefund ? { passNote: r.pass.withRefund } : {}),
    };
  } else if (cashE) {
    // Cash was the question and the answer is no: the grey pass, said plainly. The refund
    // or another flight, if owed, is listed below it.
    view = { tone: "none", passStatus: "no_cash", passTitle: r.pass.noCash };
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
      passStatus: firstOpen.status === "conditional" ? "conditional" : "owed",
      passTitle: titleFor(firstOpen, s, lang, lim),
      passCite: cite(firstOpen, s),
      ...(firstOpen.status === "conditional"
        ? { passCondition: fill(r.owedIf, { conditions: conditionText(firstOpen.conditions, s) }), passConditionShort: conditionShort(firstOpen.conditions, s) }
        : {}),
    };
  } else {
    view = { tone: "none", passStatus: "nothing_yet", passTitle: r.pass.nothingYet };
  }

  return { ...view, rows, changes, why: whyItems.map((w) => w.text), whyProofs: whyItems.map((w) => w.proof), whyKinds: whyItems.map((w) => w.kind), allClausesVerified };
}
