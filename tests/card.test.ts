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

describe("the counter card: conditions are short separate lines", () => {
  it("the airport-meals block has one line per condition and nothing chained with 'और' or 'and'", () => {
    const c = buildCard(run(sample), FLIGHT, defaultRules);
    const meals = c.blocks.find((b) => b.text.en.includes("at the airport"))!;
    expect(meals.tails!.length).toBe(3);
    for (const t of meals.tails!) {
      expect(t.hi.split(" और ").length, t.hi).toBe(1);
      expect(t.en.split(" and ").length, t.en).toBe(1);
      expect(t.hi.length).toBeLessThan(110);
    }
    expect(meals.tails![0]!.en).toMatch(/unless the reason is one of the extraordinary circumstances \(CAR 1\.4, 1\.5\)/);
  });
});

describe("the counter card", () => {
  it("the book’s flight: Hindi and English, conditional cash with its condition, one exact quote", () => {
    const c = card(sample);
    expect(c.flight).toBe(FLIGHT);
    expect(c.blocks[0]!.text).toEqual({
      en: "My flight 6E 2134 was cancelled with less than 24 hours notice.",
      hi: "मेरी उड़ान 6E 2134 24 घंटे से कम सूचना पर रद्द की गई।",
    });
    expect(c.blocks[1]!.text.en).toBe("Please give me another flight, or a full refund, as acceptable to me.");
    const cash = c.blocks.find((b) => b.big)!;
    expect(cash.text.en).toBe("Compensation, together with a full refund:");
    expect(cash.big).toEqual({ en: "Up to ₹10,000", hi: "₹10,000 तक" });
    expect(cash.tails?.map((x) => x.en)).toEqual(["This applies unless the reason is one of the extraordinary circumstances (CAR 1.4, 1.5)."]);
    expect(cash.tails?.[0]?.hi).toMatch(/^यह लागू है, जब तक कारण असाधारण परिस्थितियों \(CAR 1\.4, 1\.5\) में से एक न हो/);
    expect(c.quote?.clauseId).toBe("3.3.2");
    expect(c.quote?.cite.en).toBe("DGCA CAR Section 3, Series M, Part IV, para 3.3.2");
  });

  it("an amount is never on the card without its condition when the engine says conditional", () => {
    for (const f of scenarios) {
      const o = run(f);
      const c = buildCard(o, FLIGHT, defaultRules);
      const conditionalCash = o.entitlements.some((e) => e.kind === "cash_compensation" && e.status === "conditional");
      for (const b of c.blocks.filter((x) => x.big)) {
        if (conditionalCash) expect(b.tails?.length, JSON.stringify(f)).toBeGreaterThan(0);
      }
    }
  });

  it("weather: no amount anywhere, the refund is still asked for", () => {
    const c = card(cancellation({ noticeMin: 120, blockMin: 170, reason: "due to dense fog at Delhi" }));
    expect(JSON.stringify(c)).not.toContain("₹");
    expect(c.blocks.some((b) => b.big)).toBe(false);
    expect(c.blocks.some((b) => b.text.en.includes("a full refund"))).toBe(true);
    expect(c.quote?.text).not.toMatch(/compensation/i);
  });

  it("told in time: no amount, no 'less than' wording", () => {
    const c = card(cancellation({ noticeMin: 4320, blockMin: 170, reason: "operational reasons" }));
    expect(c.blocks[0]!.text.en).toBe("My flight 6E 2134 was cancelled.");
    expect(JSON.stringify(c)).not.toContain("₹");
  });

  it("a delay below the limit tells staff when meals fall due", () => {
    const c = card(delay({ delayMin: 135, blockMin: 180, checkedIn: true }));
    expect(c.blocks[0]!.text.en).toBe("My flight 6E 2134 is delayed by 2 hours 15 minutes.");
    expect(c.blocks.map((b) => b.text.en)).toContain("Meals and refreshments are due once the delay reaches 3 hours.");
  });

  it("denied boarding: the amount is plain when oversold is confirmed", () => {
    const c = card(deniedBoarding({ altMin: 540, overbooked: true }));
    const cash = c.blocks.find((b) => b.big)!;
    expect(cash.big?.en).toBe("Up to ₹10,000");
    expect(cash.tails).toBeUndefined();
    expect(cash.text.en).toBe("Compensation:");
    expect(c.blocks[0]!.text.en).toBe("I was denied boarding on flight 6E 2134 against my will.");
  });

  it("every card line has Hindi and English and no unfilled placeholder", () => {
    for (const f of scenarios) {
      const c = buildCard(run(f), FLIGHT, defaultRules);
      for (const b of c.blocks) {
        for (const [part, bi] of [["text", b.text], ["big", b.big], ...(b.tails ?? []).map((x) => ["tail", x] as const)] as const) {
          if (!bi) continue;
          expect(bi.en.length).toBeGreaterThan(0);
          // An exact amount such as ₹6,850 is the same in both languages and has no Hindi words.
          if (part !== "big") expect(bi.hi).toMatch(/[ऀ-ॿ]/);
          expect(bi.en + bi.hi).not.toMatch(/\{\w+\}|undefined/);
        }
      }
    }
  });
});
