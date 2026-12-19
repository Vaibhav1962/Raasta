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
  /** The amount, large. Its conditions are in the card's `conditions`, once. */
  big?: Bi;
}
/** One condition, stated once, with the things it covers: "Compensation, meals: This applies unless ...". */
export interface CardCondition {
  /** The whole line: "Compensation, meals: This applies unless ...". */
  text: Bi;
  /** The things it covers, "Compensation, meals", and the sentence alone. Spoken as two short lines. */
  items: Bi;
  applies: Bi;
}
export interface CardModel {
  flight: string;
  blocks: CardBlock[];
  /** Every condition that applies to anything asked for, each once, in a fixed order. Shown after what happened. */
  conditions: CardCondition[];
  quote: (Quote & { cite: Bi }) | null;
}

type Item = "refund" | "cash" | "meals" | "hotel" | "facilities";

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

  // The conditions, each once. A condition shared by several things is listed with all of them.
  const covers = new Map<string, Item[]>();
  const note = (e: Entitlement, item: Item) => {
    if (e.status !== "conditional") return;
    for (const code of orderedConditions(e.conditions)) covers.set(code, [...(covers.get(code) ?? []), ...(covers.get(code)?.includes(item) ? [] : [item])]);
  };

  // What is asked for: one block per entitlement that is owed or owed on a condition.

  for (const e of o.entitlements) {
    if (e.kind === "meals" && e.status === "not_yet" && e.threshold) {
      blocks.push({ text: both((s, l) => fill(s.card.mealsLater, { duration: fmtDuration(e.threshold!.delayMinutes, l) })) });
      continue;
    }
    if (!OPEN.has(e.status)) continue;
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
        });
        note(e, "refund");
        break;
      case "cash_compensation":
        if (e.amount) {
          const a = e.amount;
          blocks.push({
            text: both((s) => (e.withFullRefund ? s.card.cashWithRefund : s.card.cashAlone)),
            big: both((s) => fill(a.upTo ? s.result.pass.upTo : s.result.pass.exact, { amount: fmtRupees(a.inr) })),
          });
          note(e, "cash");
        }
        break;
      case "meals":
        blocks.push({ text: both((s) => s.card.meals) });
        note(e, "meals");
        break;
      case "hotel":
        blocks.push({ text: both((s) => s.card.hotel) });
        note(e, "hotel");
        break;
      case "airport_facilities":
        blocks.push({ text: both((s) => s.card.facilities) });
        note(e, "facilities");
        break;
    }
  }

  // One quote: the cash tier if cash is owed, otherwise the first thing asked for.
  const lead = o.entitlements.find((e) => e.kind === "cash_compensation" && OPEN.has(e.status) && e.amount) ?? o.entitlements.find((e) => OPEN.has(e.status));
  const cashOpen = o.entitlements.some((e) => e.kind === "cash_compensation" && OPEN.has(e.status));
  const q = lead ? quoteFor(lead, rules, cashOpen) : null;
  const quote = q ? { ...q, cite: both((s) => fill(s.card.quoteFrom, { id: q.clauseId })) } : null;

  const conditions: CardCondition[] = [...covers.entries()].map(([code, items]) => {
    const itemsText = both((s) => items.map((i) => s.card.items[i]).join(", "));
    const applies = both((s) => fill(s.card.applies, { conditions: (s.result.conditions as Record<string, string>)[code] ?? code }));
    return { text: both((s, l) => fill(s.card.conditionFor, { items: itemsText[l], applies: applies[l] })), items: itemsText, applies };
  });

  return { flight, blocks, conditions, quote };
}
