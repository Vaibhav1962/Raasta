// The counter card: fixed Hindi and English templates filled from the engine's outcome.
// No model writes any of it. Every amount, duration and quote comes from the outcome or
// the rules file.

import type { Entitlement, Outcome, RulesFile } from "../../../rules";
import { limitsFrom, orderedConditions } from "./describe";
import { fill, fmtDuration, fmtRupees } from "./format";
import { quoteFor, type Quote } from "./quotes";
import { en } from "../strings/en";
import { hi } from "../strings/hi";
import type { Strings } from "../strings/en";

export interface Bi {
  en: string;
  hi: string;
}
export interface CardBlock {
  text: Bi;
  /** The amount, large. Its conditions, when there are any, are in `tails`. */
  big?: Bi;
  /** One short line per open condition, never chained into one sentence. */
  tails?: Bi[];
}
export interface CardModel {
  flight: string;
  blocks: CardBlock[];
  quote: (Quote & { cite: Bi }) | null;
}

const OPEN = new Set(["owed", "conditional"]);

export function buildCard(o: Outcome, flight: string, rules: RulesFile): CardModel {
  const lim = limitsFrom(rules);
  const both = (f: (s: Strings, lang: "en" | "hi") => string): Bi => ({ en: f(en, "en"), hi: f(hi, "hi") });
  const blocks: CardBlock[] = [];

  // What happened.
  if (o.event === "cancellation") {
    blocks.push({
      text: both((s, l) =>
        o.derived.informedPer331
          ? fill(s.card.cancelledInTime, { flight })
          : fill(s.card.cancelledShort, { flight, limit: fmtDuration(lim.noticeLimit, l) }),
      ),
    });
  } else if (o.event === "delay") {
    blocks.push({ text: both((s, l) => fill(s.card.delayed, { flight, delay: fmtDuration(o.derived.delayMinutes ?? 0, l) })) });
  } else {
    blocks.push({ text: both((s) => fill(s.card.denied, { flight })) });
  }

  // What is asked for: one block per entitlement that is owed or owed on a condition.
  const tails = (e: Entitlement): Bi[] | undefined =>
    e.status === "conditional"
      ? orderedConditions(e.conditions).map((code) =>
          both((s) => fill(s.card.applies, { conditions: (s.result.conditions as Record<string, string>)[code] ?? code })),
        )
      : undefined;

  for (const e of o.entitlements) {
    if (e.kind === "meals" && e.status === "not_yet" && e.threshold) {
      blocks.push({ text: both((s, l) => fill(s.card.mealsLater, { duration: fmtDuration(e.threshold!.delayMinutes, l) })) });
      continue;
    }
    if (!OPEN.has(e.status)) continue;
    const t = tails(e);
    const withTail = t ? { tails: t } : {};
    switch (e.kind) {
      case "refund_or_alternate":
        blocks.push({
          text: both((s, l) =>
            e.ruleId === "delay.alternate_or_refund"
              ? fill(s.card.refundDelay, { window: fmtDuration(lim.altWindow, l) })
              : e.ruleId === "denied.tiers"
                ? s.card.refundDenied
                : s.card.refundCancel,
          ),
          ...withTail,
        });
        break;
      case "cash_compensation":
        if (e.amount) {
          const a = e.amount;
          blocks.push({
            text: both((s) => (e.withFullRefund ? s.card.cashWithRefund : s.card.cashAlone)),
            big: both((s) => fill(a.upTo ? s.result.pass.upTo : s.result.pass.exact, { amount: fmtRupees(a.inr) })),
            ...withTail,
          });
        }
        break;
      case "meals":
        blocks.push({ text: both((s) => s.card.meals), ...withTail });
        break;
      case "hotel":
        blocks.push({ text: both((s) => s.card.hotel), ...withTail });
        break;
      case "airport_facilities":
        blocks.push({ text: both((s) => s.card.facilities), ...withTail });
        break;
    }
  }

  // One quote: the cash tier if cash is owed, otherwise the first thing asked for.
  const lead = o.entitlements.find((e) => e.kind === "cash_compensation" && OPEN.has(e.status) && e.amount) ?? o.entitlements.find((e) => OPEN.has(e.status));
  const cashOpen = o.entitlements.some((e) => e.kind === "cash_compensation" && OPEN.has(e.status));
  const q = lead ? quoteFor(lead, rules, cashOpen) : null;
  const quote = q ? { ...q, cite: both((s) => fill(s.card.quoteFrom, { id: q.clauseId })) } : null;

  return { flight, blocks, quote };
}
