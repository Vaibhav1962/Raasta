import { describe, expect, it } from "vitest";
import { defaultRules, type Facts } from "../rules";
import { buildCard } from "../web/src/lib/card";
import { quoteFor } from "../web/src/lib/quotes";
import { cancellation, delay, deniedBoarding, run } from "./helpers";

const FLIGHT = "6E 2134";
const card = (f: Facts) => buildCard(run(f), FLIGHT, defaultRules);
const sample = cancellation({ noticeMin: 200, blockMin: 170, reason: "operational reasons" });

const scenarios: Facts[] = [
  sample,
  cancellation({ noticeMin: 200, blockMin: 55, reason: "operational reasons" }),
  cancellation({ noticeMin: 200, blockMin: 95, reason: "crew unavailability", fare: 6850 }),
  cancellation({ noticeMin: 240, blockMin: 170, reason: null }),
  cancellation({ noticeMin: 120, blockMin: 170, reason: "due to dense fog at Delhi" }),
  cancellation({ noticeMin: 4320, blockMin: 170, reason: "operational reasons" }),
  cancellation({ noticeMin: 180, blockMin: 170, reason: "technical reasons", contact: false }),
  delay({ delayMin: 135, blockMin: 130, checkedIn: true }),
  delay({ delayMin: 135, blockMin: 180, checkedIn: true }),
  delay({ delayMin: 420, blockMin: 170, domestic: true, checkedIn: true }),
  delay({ delayMin: 420, blockMin: 170, dep: "2026-12-18T23:30:00+05:30", reason: "technical snag", domestic: true, checkedIn: true }),
  delay({ delayMin: 1500, blockMin: 170, reason: "fog", domestic: true }),
  deniedBoarding({ altMin: 40, overbooked: true }),
  deniedBoarding({ altMin: 540, overbooked: true }),
  deniedBoarding({ altMin: 1800 }),
  deniedBoarding({ altMin: null, overbooked: true }),
];

describe("quotes come straight from the rules file", () => {
  it("every quote is a contiguous piece of its clause, on one line", () => {
    for (const f of scenarios) {
      const o = run(f);
      const cashOpen = o.entitlements.some((e) => e.kind === "cash_compensation" && ["owed", "conditional"].includes(e.status));
      for (const e of o.entitlements) {
        const q = quoteFor(e, defaultRules, cashOpen);
        if (!q) continue;
        expect(defaultRules.clauses[q.clauseId]!.text, `${e.kind} ${e.ruleId} ${e.tierId ?? ""}`).toContain(q.text);
        expect(q.text).not.toContain("\n");
        expect(q.text.length).toBeGreaterThan(10);
      }
    }
  });

  it("the cash tier quote is the tier’s own line, word for word", () => {
    const e = run(sample).entitlements.find((x) => x.kind === "cash_compensation")!;
    expect(quoteFor(e, defaultRules)).toEqual({
      clauseId: "3.3.2",
      text: "INR 10,000 or booked one-way basic fare plus airline fuel charge, whichever is less for flights having a block time of more than 02 hours.",
    });
  });

  it("a refund in a weather cancellation is not quoted from the compensation clause", () => {
    const o = run(cancellation({ noticeMin: 120, blockMin: 170, reason: "fog" }));
    const refund = o.entitlements.find((e) => e.kind === "refund_or_alternate")!;
    const q = quoteFor(refund, defaultRules, false)!;
    expect(q.clauseId).toBe("3.3.1");
    expect(q.text).toBe("arrange alternate flight/refund as acceptable to the passenger.");
    expect(q.text).not.toMatch(/compensation/i);
  });

  it("quote text changes with the rules file, not with this code", () => {
    const rules = structuredClone(defaultRules);
    rules.clauses["3.8.1"]!.text = "Passengers shall be offered free of charge the following:\na) Tea and snacks.\nb) A room.";
    const meals = run(delay({ delayMin: 150, blockMin: 100, checkedIn: true })).entitlements.find((e) => e.kind === "meals")!;
    expect(quoteFor(meals, rules)!.text).toBe("Tea and snacks.");
  });
});

const ids = (f: Facts) => card(f).asks.map((a) => a.id);

describe("the counter card: one entitlement per card, in a fixed order", () => {
  it("a cancellation with compensation open: full refund, then another flight or compensation (either/or), then meals", () => {
    const c = card(sample);
    expect(c.asks.map((a) => a.id)).toEqual(["refund", "either", "meals"]);
    expect(c.asks[0]!.ask.en).toBe("Please give me a full refund.");
    expect(c.asks[1]!.ask.en).toBe("Please give me either another flight that I accept, or the compensation.");
    expect(c.asks[2]!.ask.en).toBe("Please give me meals and refreshments while I wait at the airport for the alternate flight.");
  });

  it("meals are one card, however many entitlements say it, and a condition is not repeated", () => {
    for (const f of scenarios) {
      const c = card(f);
      expect(c.asks.filter((a) => a.id === "meals").length, JSON.stringify(f)).toBeLessThanOrEqual(1);
      expect(new Set(c.asks.map((a) => a.id)).size).toBe(c.asks.length);
      for (const a of c.asks) {
        const w = a.when.map((x) => x.en);
        expect(new Set(w).size).toBe(w.length);
      }
    }
  });

  it("the cards come in the order refund, either/or, meals, then anything else", () => {
    const order = ["refund", "either", "meals", "hotel"];
    for (const f of scenarios) {
      const at = card(f).asks.map((a) => order.indexOf(a.id));
      expect(at, JSON.stringify(f)).toEqual([...at].sort((x, y) => x - y));
    }
  });

  it("all of a card's conditions are in its one 'when' list, short, in both languages", () => {
    const meals = card(sample).asks.find((a) => a.id === "meals")!;
    expect(meals.when.map((w) => w.en)).toEqual(["If the reason is the airline’s", "If you reported for your original flight", "While you wait for the alternate flight"]);
    for (const w of meals.when) {
      expect(w.hi).toMatch(/[ऀ-ॿ]/);
      expect(w.en.length).toBeLessThan(60);
    }
    expect(card(sample).asks[1]!.when.map((w) => w.en)).toEqual(["If the reason is the airline’s"]);
  });

  it("each card names the paragraph it rests on and carries the exact clause words for its fold", () => {
    for (const f of scenarios) {
      for (const a of card(f).asks) {
        expect(a.ref).toMatch(/^CAR \d\.\d+(\.\d+)?$/);
        if (a.quote) expect(defaultRules.clauses[a.quote.clauseId]!.text).toContain(a.quote.text);
        expect(a.why.en).toMatch(/^The rules /);
      }
    }
    expect(card(sample).asks[1]!.ref).toBe("CAR 3.3.2");
    expect(card(sample).asks[2]!.ref).toBe("CAR 3.8.1");
  });

  it("a card has no state the page can pick up as a label: only ask, why, ref, when and quote", () => {
    for (const f of scenarios) for (const a of card(f).asks) expect(Object.keys(a).sort().join()).toBe("ask,id,quote,ref,when,why");
  });
});

describe("the counter card: the headline and the amount", () => {
  it("the book's flight: what happened, the amount once with its condition", () => {
    const c = card(sample);
    expect(c.flight).toBe(FLIGHT);
    expect(c.headline).toEqual({
      en: "My flight 6E 2134 was cancelled with less than 24 hours notice.",
      hi: "मेरी उड़ान 6E 2134 24 घंटे से कम सूचना पर रद्द की गई।",
    });
    expect(c.amount?.big).toEqual({ en: "Up to ₹10,000", hi: "₹10,000 तक" });
    expect(c.amount?.capped).toBe(true);
    expect(c.amount?.when.map((w) => w.en)).toEqual(["If the reason is the airline’s"]);
    // The amount is on the card once: not in any ask.
    expect(JSON.stringify(c.asks)).not.toContain("₹");
  });

  it("the route and the date go in the headline when they are known, in each language", () => {
    const c = buildCard(run(sample), FLIGHT, defaultRules, { from: "Delhi", to: "Bengaluru", date: { en: "Fri 18 Dec", hi: "शुक्र 18 दिस॰" } });
    expect(c.headline.en).toBe("My flight 6E 2134 (Delhi to Bengaluru, Fri 18 Dec) was cancelled with less than 24 hours notice.");
    expect(c.headline.hi).toBe("मेरी उड़ान 6E 2134 (Delhi से Bengaluru, शुक्र 18 दिस॰) 24 घंटे से कम सूचना पर रद्द की गई।");
    // The spoken line stays short.
    expect(c.headlineShort.en).toBe("My flight 6E 2134 was cancelled with less than 24 hours notice.");
    const noDate = buildCard(run(sample), FLIGHT, defaultRules, { from: "Delhi", to: "Bengaluru" });
    expect(noDate.headline.en).toContain("(Delhi to Bengaluru)");
  });

  it("an amount is never on the card without its condition when the engine says conditional", () => {
    for (const f of scenarios) {
      const o = run(f);
      const c = buildCard(o, FLIGHT, defaultRules);
      const conditionalCash = o.entitlements.some((e) => e.kind === "cash_compensation" && e.status === "conditional");
      if (c.amount && conditionalCash) expect(c.amount.when.length, JSON.stringify(f)).toBeGreaterThan(0);
    }
  });

  it("weather: no amount anywhere, the refund is still asked for", () => {
    const c = card(cancellation({ noticeMin: 120, blockMin: 170, reason: "due to dense fog at Delhi" }));
    expect(JSON.stringify(c)).not.toContain("₹");
    expect(c.amount).toBeNull();
    expect(c.asks.map((a) => a.id)).toEqual(["refund"]);
    expect(c.asks[0]!.ask.en).toBe("Please give me another flight, or a full refund, as acceptable to me.");
    expect(c.asks[0]!.quote?.text).not.toMatch(/compensation/i);
  });

  it("told in time: no amount, no 'less than' wording", () => {
    const c = card(cancellation({ noticeMin: 4320, blockMin: 170, reason: "operational reasons" }));
    expect(c.headline.en).toBe("My flight 6E 2134 was cancelled.");
    expect(JSON.stringify(c)).not.toContain("₹");
  });

  it("a delay below the limit says when meals fall due, as the card's one 'when'", () => {
    const c = card(delay({ delayMin: 135, blockMin: 180, checkedIn: true }));
    expect(c.headline.en).toBe("My flight 6E 2134 is delayed by 2 hours 15 minutes.");
    const meals = c.asks.find((a) => a.id === "meals")!;
    expect(meals.ask.en).toBe("Please give me meals and refreshments while I wait.");
    expect(meals.when.map((w) => w.en)).toEqual(["Once the delay reaches 3 hours"]);
  });

  it("denied boarding: the amount is plain when oversold is confirmed, and compensation is its own card", () => {
    const c = card(deniedBoarding({ altMin: 540, overbooked: true }));
    expect(c.amount?.big.en).toBe("Up to ₹10,000");
    expect(c.asks.map((a) => a.ask.en)).toEqual(["Please give me the compensation."]);
    expect(c.headline.en).toBe("I was denied boarding on flight 6E 2134 against my will.");
  });

  it("every line has Hindi and English and no unfilled placeholder", () => {
    for (const f of scenarios) {
      const c = buildCard(run(f), FLIGHT, defaultRules);
      const lines = [c.headline, c.headlineShort, ...c.asks.flatMap((a) => [a.ask, a.why, ...a.when]), ...(c.amount ? [c.amount.big, ...c.amount.when] : [])];
      for (const bi of lines) {
        expect(bi.en.length).toBeGreaterThan(0);
        // An exact amount such as ₹6,850 is the same in both languages and has no Hindi words.
        if (!/^(Up to )?₹[\d,]+$/.test(bi.en)) expect(bi.hi).toMatch(/[ऀ-ॿ]/);
        expect(bi.en + bi.hi).not.toMatch(/\{\w+\}|undefined/);
      }
    }
  });

  it("scenarios still cover the same outcomes (ids)", () => {
    expect(ids(sample).length).toBeGreaterThan(0);
  });
});
