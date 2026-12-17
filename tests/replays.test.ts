import { describe, expect, it } from "vitest";
import raw from "../data/replays.json";
import { defaultRules } from "../rules";
import { describeOutcome } from "../web/src/lib/describe";
import { dayById, passengerState, replayDays } from "../web/src/lib/replay";
import { buildLetter } from "../web/src/lib/letter";
import { check } from "../web/src/lib/letter";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

const all = replayDays().flatMap((d) => d.passengers.map((p) => ({ day: d, p })));

describe("the two real days", () => {
  it("are the IndiGo crew shortage of 5 December 2025 and the Delhi fog of 31 December 2025", () => {
    expect(replayDays().map((d) => [d.id, d.date])).toEqual([
      ["indigo-crew-2025-12-05", "2025-12-05"],
      ["delhi-fog-2025-12-31", "2025-12-31"],
    ]);
    expect(dayById("delhi-fog-2025-12-31")?.title.en).toBe("Delhi fog");
    expect(dayById("nope")).toBeUndefined();
  });

  it("each has public facts with a source link, in both languages, flagged unverified", () => {
    for (const d of replayDays()) {
      expect(d.facts.length, d.id).toBeGreaterThanOrEqual(2);
      for (const f of d.facts) {
        expect(f.source_url, d.id).toMatch(/^https:\/\//);
        expect(f.source_title.length).toBeGreaterThan(10);
        expect(f.text.en.length).toBeGreaterThan(10);
        expect(f.text.hi).toMatch(/[ऀ-ॿ]/);
        expect(f.verified).toBe(false);
      }
    }
  });

  it("the fog day carries the 148 cancellations the book cites", () => {
    expect(dayById("delhi-fog-2025-12-31")!.facts[0]!.text.en).toBe("148 flights were cancelled at Delhi airport that day.");
  });

  it("the data says plainly that the passengers and messages are samples", () => {
    expect(raw._note).toMatch(/SAMPLES/);
    expect(raw._note).toMatch(/not real people/);
  });
});

describe("every sample passenger goes through the real pipeline", () => {
  it("has four per day", () => {
    for (const d of replayDays()) expect(d.passengers).toHaveLength(4);
  });

  for (const { day, p } of all) {
    describe(`${day.id} / ${p.id}`, () => {
      const st = passengerState(day, p);

      it("the message reads as a flight message on the day's own date", () => {
        expect(st.parsed.looksLikeFlightMessage).toBe(true);
        expect(st.form.dep.slice(0, 10)).toBe(day.date);
        expect(st.form.airline).toBe("IndiGo");
      });

      it("the engine accepts the confirmed facts", () => {
        expect(st.decision.status).toBe("ok");
      });

      it("the engine's result is the stored expected result", () => {
        if (st.decision.status !== "ok") throw new Error("rejected");
        const e = (kind: string) => st.decision.status === "ok" ? st.decision.entitlements.find((x) => x.kind === kind) : undefined;
        if (p.expected.refund) expect(e("refund_or_alternate")?.status, "refund").toBe(p.expected.refund);
        if (p.expected.meals) expect(e("meals")?.status, "meals").toBe(p.expected.meals);
        if (p.expected.hotel) expect(e("hotel")?.status, "hotel").toBe(p.expected.hotel);
        if (p.expected.cash) {
          const cash = e("cash_compensation");
          expect(cash?.status, "cash").toBe(p.expected.cash.status);
          if (p.expected.cash.inr !== undefined) expect(cash?.amount).toMatchObject({ inr: p.expected.cash.inr, upTo: p.expected.cash.upTo });
        }
      });

      it("conditional cash is shown with its condition, in both languages", () => {
        if (st.decision.status !== "ok") throw new Error("rejected");
        for (const [s, lang] of [[en, "en"], [hi, "hi"]] as const) {
          const v = describeOutcome(st.decision, lang, s, defaultRules);
          if (st.decision.entitlements.some((x) => x.kind === "cash_compensation" && x.status === "conditional")) {
            expect(v.passCondition, `${p.id} ${lang}`).toBeTruthy();
            expect(v.passAmount).toBeTruthy();
          }
        }
      });
    });
  }
});

describe("what the book shows for the Delhi fog morning", () => {
  const fog = dayById("delhi-fog-2025-12-31")!;
  const get = (id: string) => {
    const st = passengerState(fog, fog.passengers.find((x) => x.id === id)!);
    if (st.decision.status !== "ok") throw new Error("rejected");
    return { st, v: describeOutcome(st.decision, "en", en, defaultRules) };
  };

  it("05:40 fog, 2 h notice: refund or another flight, no cash", () => {
    const { v, st } = get("fog-1");
    expect(st.form.reason).toBe("dense fog at Delhi");
    expect(v.tone).toBe("none");
    expect(v.passTitle).toBe("No cash");
    expect(v.noCashNote).toBe("Weather cancellations don't pay cash. Here's what you're still owed.");
  });

  it("06:15 technical, 4 h 30 min: meals now (conditional on the cause), hotel only past 24 h", () => {
    const { v } = get("fog-2");
    expect(v.passTitle).toBe("Meals and refreshments");
    expect(v.passCondition).toContain("unless the airline shows extraordinary circumstances");
    expect(v.rows.find((r) => r.kind === "hotel")?.statusLine).toBe("Not yet. Unlocks once the delay is more than 24 hours.");
  });

  it("07:05 crew, 3 h notice: up to 7,500 and a refund, conditional", () => {
    const { v } = get("fog-3");
    expect(v.passAmount).toBe("Up to ₹7,500");
    expect(v.passCondition).toContain("unless the airline shows extraordinary circumstances");
    expect(v.passNote).toContain("full refund");
  });

  it("07:50 reason not given: refund certain, cash conditional", () => {
    const { v } = get("fog-4");
    expect(v.rows.find((r) => r.kind === "refund_or_alternate")?.statusLine).toBe("Yours to claim");
    expect(v.passAmount).toBe("Up to ₹10,000");
    expect(v.passCondition).toBeTruthy();
  });
});

describe("the IndiGo day", () => {
  const day = dayById("indigo-crew-2025-12-05")!;
  const view = (id: string) => {
    const st = passengerState(day, day.passengers.find((x) => x.id === id)!);
    if (st.decision.status !== "ok") throw new Error("rejected");
    return describeOutcome(st.decision, "en", en, defaultRules);
  };

  it("operational reasons, 3 h 20 min notice, 2 h 50 min flight: up to 10,000, conditional", () => {
    const v = view("indigo-1");
    expect(v.passAmount).toBe("Up to ₹10,000");
    expect(v.passCondition).toBeTruthy();
  });
  it("crew unavailability on a 55 minute flight: up to 5,000, conditional", () => {
    expect(view("indigo-2").passAmount).toBe("Up to ₹5,000");
  });
  it("told three days before: no cash", () => {
    expect(view("indigo-3").tone).toBe("none");
  });
  it("no contact details given at booking: no cash", () => {
    const v = view("indigo-4");
    expect(v.tone).toBe("none");
    expect(v.passNote).toContain("no phone number or email");
  });
});

describe("a sample passenger's letter is never something that can be sent", () => {
  it("the letters still pass their own checker, so a replay never shows a bad letter", () => {
    for (const { day, p } of all) {
      const st = passengerState(day, p);
      if (st.decision.status !== "ok") throw new Error("rejected");
      const input = { outcome: st.decision, facts: st.facts, rules: defaultRules, airline: st.form.airline, from: st.form.from, to: st.form.to, name: "Sample" };
      expect(check(input, buildLetter(input)).ok, p.id).toBe(true);
    }
  });
});
