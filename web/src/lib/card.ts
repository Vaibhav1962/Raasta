// The counter card: fixed Hindi and English templates filled from the engine's outcome.
// No model writes any of it. Every amount, duration and quote comes from the outcome or
// the rules file.
//
// One entitlement per card, in a fixed order: a full refund; then another flight or compensation (an either/or);
// then meals and refreshments; then anything else (a hotel). A card has the ask, one line of why with its paragraph,
// one "when this applies" line, and the exact clause behind a fold. The amount is on the card once, not on a block.

import type { Entitlement, Outcome, RulesFile } from "../../../rules";
import { conditionShort, limitsFrom } from "./describe";
import { fill, fmtDuration, fmtRupees } from "./format";
import { quoteFor, type Quote } from "./quotes";
import { en } from "../strings/en";
import { hi } from "../strings/hi";
import type { Strings } from "../strings/en";

export interface Bi {
  en: string;
  hi: string;
}

/** What the passenger knows about the flight, to put in the headline: the route as typed and the flight's date. */
export interface Where {
  from?: string;
  to?: string;
  /** The date as "Fri 18 Dec", per language. */
  date?: Bi;
}

export type AskId = "refund" | "either" | "meals" | "hotel";

export interface CardAsk {
  id: AskId;
  /** What to ask for, in the words a passenger would say it. */
  ask: Bi;
  /** One muted line: what the rules say. */
  why: Bi;
  /** The paragraph it rests on, "CAR 3.3.2". The same in both languages. */
  ref: string;
  /** Every condition for this card, each a short phrase. They are shown in one line. Empty when there is none. */
  when: Bi[];
  /** The exact clause words, for the fold. Null where no single piece of a clause stands behind the card. */
  quote: Quote | null;
}

export interface CardAmount {
  /** "Up to ₹10,000", the biggest thing on the page. */
  big: Bi;
  /** A cap: the exact figure needs her fare. */
  capped: boolean;
  /** Its conditions, short, beside it. */
  when: Bi[];
}

export interface CardModel {
  flight: string;
  /** What happened, with the route and the date when they are known. */
  headline: Bi;
  /** The same without the route and date: the spoken line stays short (the audio service takes lines of at most 100 characters). */
  headlineShort: Bi;
  amount: CardAmount | null;
  asks: CardAsk[];
}

const OPEN = new Set(["owed", "conditional"]);

export function buildCard(o: Outcome, flight: string, rules: RulesFile, where: Where = {}): CardModel {
  const lim = limitsFrom(rules);
  const both = (f: (s: Strings, lang: "en" | "hi") => string): Bi => ({ en: f(en, "en"), hi: f(hi, "hi") });
  const whenOf = (codes: string[]): Bi[] => {
    const e = conditionShort(codes, en);
    const h = conditionShort(codes, hi);
    return e.map((t, i) => ({ en: t, hi: h[i]! }));
  };
  const unionWhen = (es: Entitlement[]): Bi[] => {
    const seen = new Set<string>();
    const codes: string[] = [];
    for (const e of es) for (const c of e.conditions) if (!seen.has(c)) (seen.add(c), codes.push(c));
    return whenOf(codes);
  };
  const ref = (q: Quote | null, e: Entitlement) => `CAR ${q?.clauseId ?? e.clauses[0]?.id ?? ""}`.trim();

  // The headline: what happened, with the route and the date in brackets when they are known.
  const whereText = (s: Strings, lang: "en" | "hi") => {
    const parts = [where.from && where.to ? fill(s.card.route, { from: where.from, to: where.to }) : "", where.date?.[lang] ?? ""].filter(Boolean);
    return parts.length > 0 ? fill(s.card.where, { parts: parts.join(", ") }) : "";
  };
  const headlineWith = (withWhere: boolean) =>
    both((s, l) => {
      const w = withWhere ? whereText(s, l) : "";
      if (o.event === "cancellation") {
        return o.derived.informedPer331
          ? fill(s.card.cancelledInTime, { flight, where: w })
          : fill(s.card.cancelledShort, { flight, where: w, limit: fmtDuration(lim.noticeLimit, l) });
      }
      if (o.event === "delay") return fill(s.card.delayed, { flight, where: w, delay: fmtDuration(o.derived.delayMinutes ?? 0, l) });
      return fill(s.card.denied, { flight, where: w });
    });
  const headline = headlineWith(true);
  const headlineShort = headlineWith(false);

  const open = o.entitlements.filter((e) => OPEN.has(e.status));
  const cashOpen = open.some((e) => e.kind === "cash_compensation" && e.amount);
  const cash = open.find((e) => e.kind === "cash_compensation" && e.amount);
  const refund = open.find((e) => e.kind === "refund_or_alternate");
  const asks: CardAsk[] = [];

  // 1 and 2. A refund, then another flight or compensation.
  if (refund) {
    const q = quoteFor(refund, rules, cashOpen);
    if (cashOpen && o.event === "cancellation") {
      // 3.3.2: the full refund is one card; the choice between another flight and compensation is the next.
      asks.push({ id: "refund", ask: both((s) => s.card.askRefund), why: both((s) => s.card.whyRefund), ref: ref(q, refund), when: whenOf(refund.conditions), quote: q });
      const qc = cash ? quoteFor(cash, rules, true) : null;
      asks.push({ id: "either", ask: both((s) => s.card.askEither), why: both((s) => s.card.whyEither), ref: ref(qc, cash!), when: unionWhen(cash ? [cash] : []), quote: qc });
    } else {
      const delayRule = refund.ruleId === "delay.alternate_or_refund";
      asks.push({
        id: "refund",
        ask: both((s, l) => (delayRule ? fill(s.card.refundDelay, { window: fmtDuration(lim.altWindow, l) }) : refund.ruleId === "denied.tiers" ? s.card.refundDenied : s.card.refundCancel)),
        why: both((s) => (delayRule ? s.card.whyDelayRefund : s.card.whyRefundOrAlt)),
        ref: ref(q, refund),
        when: whenOf(refund.conditions),
        quote: q,
      });
    }
  }
  if (cash && !(refund && o.event === "cancellation")) {
    // Denied boarding (or compensation with no refund entitlement): compensation alone.
    const qc = quoteFor(cash, rules, true);
    asks.push({ id: "either", ask: both((s) => s.card.askCash), why: both((s) => s.card.whyCash), ref: ref(qc, cash), when: unionWhen([cash]), quote: qc });
  }

  // 3. Meals and refreshments: one card, however many entitlements say it (meals, airport meals, meals due later).
  const mealsOpen = open.filter((e) => e.kind === "meals" || e.kind === "airport_facilities");
  const mealsLater = o.entitlements.find((e) => e.kind === "meals" && e.status === "not_yet" && e.threshold);
  const mealsFor = mealsOpen[0] ?? mealsLater;
  if (mealsFor) {
    const q = quoteFor(mealsFor, rules, cashOpen);
    const airportOnly = mealsOpen.length > 0 && mealsOpen.every((e) => e.kind === "airport_facilities");
    const when = mealsOpen.length > 0 ? unionWhen(mealsOpen) : [both((s, l) => fill(s.card.mealsWhen, { duration: fmtDuration(mealsLater!.threshold!.delayMinutes, l) }))];
    asks.push({ id: "meals", ask: both((s) => (airportOnly ? s.card.mealsAirport : s.card.meals)), why: both((s) => s.card.whyMeals), ref: ref(q, mealsFor), when, quote: q });
  }

  // 4. Anything else.
  for (const e of open.filter((x) => x.kind === "hotel")) {
    const q = quoteFor(e, rules, cashOpen);
    asks.push({ id: "hotel", ask: both((s) => s.card.hotel), why: both((s) => s.card.whyHotel), ref: ref(q, e), when: whenOf(e.conditions), quote: q });
  }

  const amount: CardAmount | null =
    cash?.amount
      ? { big: both((s) => fill(cash.amount!.upTo ? s.result.pass.upTo : s.result.pass.exact, { amount: fmtRupees(cash.amount!.inr) })), capped: cash.amount.upTo, when: whenOf(cash.conditions) }
      : null;

  return { flight, headline, headlineShort, amount, asks };
}
