import { describe, expect, it } from "vitest";
import { defaultRules, type Facts } from "../rules";
import { describeOutcome, type ResultView } from "../web/src/lib/describe";
import type { Lang } from "../web/src/lib/format";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";
import { cancellation, delay, deniedBoarding, run } from "./helpers";

const view = (f: Facts, lang: Lang = "en"): ResultView => describeOutcome(run(f), lang, lang === "en" ? en : hi, defaultRules);

const sample = cancellation({ noticeMin: 200, blockMin: 170, reason: "due to operational reasons" });

describe("the pass for a conditional cash entitlement", () => {
  it("puts the condition directly above the amount and says 'up to' when the fare is unknown", () => {
    const v = view(sample);
    expect(v.tone).toBe("owed");
    expect(v.passTitle).toBe("Compensation");
    expect(v.passCondition).toBe("Owed unless the reason is one of the extraordinary circumstances (CAR 1.4, 1.5)");
    expect(v.passAmount).toBe("Up to ₹10,000");
    expect(v.passNote).toBe("With a full refund. Or another flight, if you accept one.");
  });

  it("with the fare known the exact figure is still conditional", () => {
    const v = view(cancellation({ noticeMin: 200, blockMin: 170, reason: "operational reasons", fare: 6850 }));
    expect(v.passAmount).toBe("₹6,850");
    expect(v.passCondition).toContain("unless the reason is one of the extraordinary circumstances (CAR 1.4, 1.5)");
  });

  it("explains the figure from the engine’s own numbers", () => {
    const v = view(sample);
    expect(v.why).toEqual([
      "You were told 3 hours 20 minutes before departure.",
      "That is less than 24 hours.",
      "The rules don’t say whether “due to operational reasons” counts as extraordinary circumstances, so the cash is conditional.",
      "The flight is 2 hours 50 minutes long, so the limit is ₹10,000.",
      "Type your base fare plus fuel in the box on this screen to see the exact amount.",
    ]);
    const withFare = view(cancellation({ noticeMin: 200, blockMin: 170, reason: "operational reasons", fare: 6850 }));
    expect(withFare.why).toContain("Cash is the lower of ₹10,000 and your base fare plus fuel.");
  });
});

describe("the honest cases are grey and say so plainly", () => {
  it("weather: no cash, the book’s sentence, and the refund still listed", () => {
    const v = view(cancellation({ noticeMin: 120, blockMin: 170, reason: "due to dense fog at Delhi" }));
    expect(v.tone).toBe("none");
    expect(v.passTitle).toBe("No cash");
    expect(v.noCashNote).toBe("Weather cancellations don’t pay cash. Here’s what you’re still owed.");
    expect(v.rows.find((r) => r.kind === "refund_or_alternate")?.statusLine).toBe("Yours to claim");
    expect(v.rows.find((r) => r.kind === "airport_facilities")?.statusLine).toBe("The rules don’t say this is owed here.");
    expect(JSON.stringify(v)).not.toContain("₹");
  });

  it("a cause beyond control that is not weather uses the general sentence", () => {
    const v = view(cancellation({ noticeMin: 120, blockMin: 170, reason: "air traffic control restrictions" }));
    expect(v.noCashNote).toBe("Cancellations for causes beyond the airline’s control don’t pay cash. Here’s what you’re still owed.");
  });

  it("told 24 hours or more before: no cash, with the limit taken from the rules", () => {
    const v = view(cancellation({ noticeMin: 4320, blockMin: 170, reason: "operational reasons" }));
    expect(v.tone).toBe("none");
    expect(v.passNote).toBe("Not owed: you were told 24 hours or more before departure");
    expect(v.rows.find((r) => r.kind === "cash_compensation")?.cite).toBe("CAR 3.3.1, 3.3.2");
  });

  it("no contact details: no cash", () => {
    const v = view(cancellation({ noticeMin: 180, blockMin: 170, reason: "technical reasons", contact: false }));
    expect(v.tone).toBe("none");
    expect(v.passNote).toContain("no phone number or email");
  });

  it("denied boarding rebooked within an hour: no cash", () => {
    const v = view(deniedBoarding({ altMin: 40, overbooked: true }));
    expect(v.tone).toBe("none");
    expect(v.passNote).toBe("Not owed: your alternate flight leaves within 1 hour of the original");
  });
});

describe("delays and denied boarding", () => {
  it("a delay below the meals limit says what unlocks and when", () => {
    const v = view(delay({ delayMin: 135, blockMin: 180, checkedIn: true }));
    expect(v.tone).toBe("none");
    expect(v.passTitle).toBe("Nothing is owed yet");
    expect(v.rows.find((r) => r.kind === "meals")?.statusLine).toBe("Not yet. Unlocks once the delay reaches 3 hours.");
    expect(v.rows.find((r) => r.kind === "hotel")?.statusLine).toBe("Not yet. Unlocks once the delay is more than 24 hours.");
  });

  it("a delay that has reached the limit is conditional on the cause, never flat", () => {
    const v = view(delay({ delayMin: 135, blockMin: 130, checkedIn: true }));
    expect(v.tone).toBe("owed");
    expect(v.passTitle).toBe("Meals and refreshments");
    expect(v.passCondition).toContain("unless the reason is one of the extraordinary circumstances (CAR 1.4, 1.5)");
  });

  it("a long domestic delay names the alternate-flight window from the rules", () => {
    const v = view(delay({ delayMin: 420, blockMin: 170, domestic: true, checkedIn: true }));
    expect(v.rows.find((r) => r.kind === "refund_or_alternate")?.title).toBe("Another flight within 6 hours, or a full refund");
  });

  it("denied boarding after 9 hours: owed, with the formula and the ceiling", () => {
    const v = view(deniedBoarding({ altMin: 540, overbooked: true }));
    expect(v.tone).toBe("owed");
    expect(v.passAmount).toBe("Up to ₹10,000");
    expect(v.passCondition).toBeUndefined();
    expect(v.why).toContain("Compensation is 200% of your base fare plus fuel, up to ₹10,000.");
  });

  it("denied boarding with no alternate: the full refund is the note", () => {
    const v = view(deniedBoarding({ altMin: null, overbooked: true }));
    expect(v.passAmount).toBe("Up to ₹20,000");
    expect(v.passNote).toBeDefined();
  });
});

describe("conditional wording is never dropped, in either language", () => {
  const scenarios: Facts[] = [
    sample,
    cancellation({ noticeMin: 200, blockMin: 170, reason: "operational reasons", fare: 6850 }),
    cancellation({ noticeMin: 200, blockMin: 55, reason: "operational reasons" }),
    cancellation({ noticeMin: 300, blockMin: 95, reason: "crew unavailability" }),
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
    deniedBoarding({ altMin: 540 }),
    deniedBoarding({ altMin: 1800, overbooked: true }),
    deniedBoarding({ altMin: null, overbooked: true }),
  ];

  for (const lang of ["en", "hi"] as const) {
    it(`${lang}: a conditional entitlement always carries its condition; no placeholder is left unfilled`, () => {
      for (const f of scenarios) {
        const o = run(f);
        const v = describeOutcome(o, lang, lang === "en" ? en : hi, defaultRules);
        const cash = o.entitlements.find((e) => e.kind === "cash_compensation" && e.status === "conditional");
        if (cash && v.passAmount) {
          expect(v.passCondition, JSON.stringify(f)).toBeTruthy();
          expect(v.passCondition).not.toContain("undefined");
        }
        for (const e of o.entitlements.filter((x) => x.status === "conditional")) {
          const row = v.rows.find((r) => r.kind === e.kind && r.ruleId === e.ruleId)!;
          expect(row.statusLine, `${e.kind} ${e.ruleId}`).not.toBe(lang === "en" ? en.result.owedNow : hi.result.owedNow);
        }
        const all = JSON.stringify(v);
        expect(all).not.toMatch(/\{\w+\}|undefined|\[object/);
      }
    });
  }

  it("every condition and reason code the engine emits has wording in both languages", () => {
    const conds = new Set<string>();
    const reasons = new Set<string>();
    for (const f of scenarios) {
      for (const e of run(f).entitlements) {
        e.conditions.forEach((c) => conds.add(c));
        e.reasons.forEach((r) => reasons.add(r));
      }
    }
    for (const s of [en, hi]) {
      for (const c of conds) expect((s.result.conditions as Record<string, string>)[c], c).toBeTruthy();
      for (const r of reasons) expect((s.result.reasons as Record<string, string>)[r], r).toBeTruthy();
    }
  });

  it("English and Hindi have the same keys at every level", () => {
    const keys = (o: unknown, p = ""): string[] =>
      typeof o === "object" && o !== null ? Object.entries(o).flatMap(([k, v]) => keys(v, `${p}${p ? "." : ""}${k}`)) : [p];
    expect(keys(hi)).toEqual(keys(en));
  });
});

describe("Hindi", () => {
  it("renders the pass and its condition in Devanagari", () => {
    const v = view(sample, "hi");
    expect(v.passTitle).toBe("मुआवज़ा");
    expect(v.passAmount).toBe("₹10,000 तक");
    expect(v.passCondition).toMatch(/असाधारण परिस्थितियों/);
    expect(v.why[0]).toBe("आपको रवानगी से 3 घंटे 20 मिनट पहले बताया गया।");
  });
});

describe("trust line input", () => {
  it("reports whether every cited clause is verified", () => {
    expect(view(sample).allClausesVerified).toBe(defaultRules.clauses["3.3.2"]!.verified && defaultRules.clauses["1.4"]!.verified && defaultRules.clauses["1.5"]!.verified);
  });
});
