import { describe, expect, it } from "vitest";
import raw from "../data/samples.json";
import { defaultRules } from "../rules";
import { describeOutcome } from "../web/src/lib/describe";
import { runSample, sampleList, tomorrow } from "../web/src/lib/samples";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

const today = { y: 2026, m: 12, d: 17 };
const run = (id: string, t = today) => runSample(sampleList().find((s) => s.id === id)!, t);
const view = (id: string, lang: "en" | "hi" = "en") => {
  const r = run(id);
  if (r.decision.status !== "ok") throw new Error("rejected: " + JSON.stringify(r.decision));
  return { r, d: r.decision, v: describeOutcome(r.decision, lang, lang === "en" ? en : hi, defaultRules) };
};

describe("the three start-screen samples", () => {
  it("are the IndiGo cancellation, the fog delay and the 20-minute reschedule", () => {
    expect(sampleList().map((s) => s.id)).toEqual(["indigo-cancel", "fog-delay", "short-reschedule"]);
  });

  it("say in the data that they are samples, not real passengers", () => {
    expect(raw._note).toMatch(/SAMPLES/);
    expect(raw._note).toMatch(/not real passengers/);
  });

  it("each message is dated tomorrow, so a sample never shows a flight in the past", () => {
    expect(run("indigo-cancel").message).toContain("on 18 Dec,");
    expect(run("indigo-cancel", { y: 2026, m: 12, d: 31 }).message).toContain("on 1 Jan,");
    expect(tomorrow({ y: 2026, m: 2, d: 28 })).toEqual({ y: 2026, m: 3, d: 1 });
    expect(tomorrow({ y: 2028, m: 2, d: 28 })).toEqual({ y: 2028, m: 2, d: 29 });
  });

  it("every message is read by the real parser, and the engine accepts the facts", () => {
    for (const s of sampleList()) {
      const r = runSample(s, today);
      expect(r.parsed.looksLikeFlightMessage, s.id).toBe(true);
      expect(r.decision.status, s.id).toBe("ok");
      expect(r.form.dep.slice(0, 10), s.id).toBe("2026-12-18");
    }
  });

  it("the IndiGo cancellation: cash up to ₹10,000, conditional, with a full refund", () => {
    const { d, v } = view("indigo-cancel");
    expect(d.event).toBe("cancellation");
    expect(d.entitlements.find((e) => e.kind === "cash_compensation")).toMatchObject({ status: "conditional", amount: { inr: 10000, upTo: true } });
    expect(v.passAmount).toBe("Up to ₹10,000");
    expect(v.passCondition).toContain("unless the reason is one of the extraordinary circumstances (CAR 1.4, 1.5)");
  });

  it("the fog delay: meals are excused for the weather, nothing is owed yet, and it says why", () => {
    const { d, v } = view("fog-delay");
    expect(d.event).toBe("delay");
    expect(d.derived.delayMinutes).toBe(270);
    expect(d.derived.cause.class).toBe("outside_control");
    expect(d.entitlements.find((e) => e.kind === "meals")).toMatchObject({ status: "not_owed", reasons: ["cause_outside_airline_control"] });
    expect(v.tone).toBe("none");
    expect(v.rows.find((r) => r.kind === "meals")?.statusLine).toBe("Not owed: the cause is outside the airline’s control");
  });

  it("the 20-minute reschedule claims nothing: no cash, nothing open", () => {
    const { d, v } = view("short-reschedule");
    expect(d.event).toBe("delay");
    expect(d.derived.delayMinutes).toBe(20);
    expect(d.entitlements.every((e) => !["owed", "conditional"].includes(e.status))).toBe(true);
    expect(d.entitlements.some((e) => e.kind === "cash_compensation")).toBe(false);
    expect(v.tone).toBe("none");
    expect(v.passTitle).toBe("Nothing is owed yet");
    expect(v.passAmount).toBeUndefined();
  });

  it("all three work in Hindi too", () => {
    for (const s of sampleList()) {
      const r = runSample(s, today);
      if (r.decision.status !== "ok") throw new Error("rejected");
      const v = describeOutcome(r.decision, "hi", hi, defaultRules);
      expect(JSON.stringify(v)).not.toMatch(/\{\w+\}|undefined/);
      expect(s.label.hi).toMatch(/[ऀ-ॿ]/);
    }
  });
});
