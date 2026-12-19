// "What you can still do": the block at the end of the result when no cash is owed, and "Airline replied?" as a real button.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { defaultRules } from "../rules";
import { summarize } from "../web/src/lib/departures";
import { evaluate } from "../web/src/lib/form";
import { canAskReason, canAskReasonInWriting, chooseReasonRequest } from "../web/src/lib/reasonRequest";
import { runMessage } from "../web/src/lib/pipeline";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

const today = { y: 2026, m: 12, d: 18 };
const ctx = { arrival: "2026-12-20T09:00", told: "2026-12-20T02:00", contact: "yes" as const, checkedIn: "yes" as const };
const msg = (event: string, reason: string) => `IndiGo: Flight 6E 2134 DEL-BOM on 20 Dec, scheduled 06:00, ${event} due to ${reason}.`;

describe("when it shows", () => {
  const weather = runMessage(msg("is cancelled", "weather"), today, ctx);
  const ordinary = runMessage(msg("is cancelled", "operational reasons"), today, ctx);
  const shortDelay = runMessage("IndiGo: Flight 6E 2134 DEL-BOM on 20 Dec, scheduled 06:00, is delayed by 1 hour due to technical reasons.", today, ctx);

  it("a weather cancellation has no cash, so the block shows", () => {
    expect(weather.decision.status).toBe("ok");
    if (weather.decision.status !== "ok") return;
    expect(summarize(weather.form, weather.decision, "en", en).view.tone).toBe("none");
  });

  it("a cancellation with cash owed does not show it", () => {
    if (ordinary.decision.status !== "ok") throw new Error("expected a decision");
    expect(summarize(ordinary.form, ordinary.decision, "en", en).view.tone).toBe("owed");
  });

  it("a short delay owes nothing, and the block shows", () => {
    if (shortDelay.decision.status !== "ok") throw new Error("expected a decision");
    const s = summarize(shortDelay.form, shortDelay.decision, "en", en);
    expect(s.view.tone).toBe("none");
    expect(s.nothingOwed).toBe(true);
  });
});

describe("the reason in writing, with nothing owed", () => {
  it("is open for a cancellation or a delay whatever the outcome, and not for a denied boarding", () => {
    const delay = runMessage("IndiGo: Flight 6E 2134 DEL-BOM on 20 Dec, scheduled 06:00, is delayed by 1 hour.", today, ctx);
    if (delay.decision.status !== "ok") throw new Error("expected a decision");
    expect(canAskReason(delay.decision)).toBe(false); // the old test: something must be owed
    expect(canAskReasonInWriting(delay.decision)).toBe(true);
    expect(canAskReasonInWriting({ ...delay.decision, event: "denied_boarding" })).toBe(false);
  });

  it("the message is built and passes its own checker for a case where nothing is owed", () => {
    const r = runMessage("IndiGo: Flight 6E 2134 DEL-BOM on 20 Dec, scheduled 06:00, is delayed by 1 hour.", today, ctx);
    if (r.decision.status !== "ok") throw new Error("expected a decision");
    const { facts } = evaluate(r.form);
    const chosen = chooseReasonRequest({ outcome: r.decision, facts, rules: defaultRules, airline: r.form.airline, from: r.form.from, to: r.form.to, name: "Test" });
    expect(chosen.check.ok).toBe(true);
    expect(chosen.text).toContain("3.10.3");
  });
});

describe("the words", () => {
  it("both languages have the same keys, none empty", () => {
    expect(Object.keys(hi.result.still).sort()).toEqual(Object.keys(en.result.still).sort());
    for (const lang of [en, hi]) {
      const s = lang.result.still;
      for (const v of [s.title, s.intro, s.reason.title, s.reason.body, s.reason.button, s.refund.title, s.refund.body, s.records.title, s.records.body, s.grievance.title, s.grievance.body]) expect(v.trim().length).toBeGreaterThan(0);
    }
  });

  it("every paragraph it names is in the rules file, and the text says what that paragraph says", () => {
    const clauses = defaultRules.clauses;
    for (const id of ["3.10.3", "3.10.4", "3.9.2", "3.9.3"]) expect(clauses[id], id).toBeDefined();
    for (const body of [en.result.still.reason.body, en.result.still.grievance.body, hi.result.still.reason.body, hi.result.still.grievance.body]) {
      for (const [, id] of body.matchAll(/(3\.\d+\.\d+)/g)) expect(clauses[id!], id).toBeDefined();
    }
    expect(clauses["3.10.4"]!.text).toMatch(/Nodal officer and Appellate Authority/i);
    expect(clauses["3.9.2"]!.text).toMatch(/Air Sewa/i);
    expect(clauses["3.9.3"]!.text).toMatch(/statutory body\/court/i);
  });

  it("promises no amount and no outcome", () => {
    for (const lang of [en, hi]) {
      const s = lang.result.still;
      for (const v of [s.reason.body, s.records.body, s.grievance.body]) expect(v).not.toMatch(/₹|\bINR\b|\bRs\b|guarantee|गारंटी/i);
    }
  });
});

describe("the result screen", () => {
  const src = readFileSync("web/src/screens/Result.tsx", "utf8");
  it("shows the block only when no cash is owed, after the folds and before the trust line", () => {
    expect(src).toMatch(/view\.tone === "none" && \(\s*<section className="still"/);
    expect(src.indexOf('<Fold id="why"')).toBeLessThan(src.indexOf('className="still"'));
    expect(src.indexOf('className="still"')).toBeLessThan(src.indexOf("<TrustLine kind={allVerified"));
  });
  it("says the refund once, in the Certain tier, and no longer repeats it here", () => {
    expect(src).toMatch(/tiers\.certain\.length > 0/);
    expect(src).not.toMatch(/still\.refund/);
  });
  it("'Airline replied?' is a button, not a card", () => {
    expect(src).toMatch(/<Button type="button" variant="secondary" className="btn--auto" onClick=\{\(\) => navigate\("\/reply"\)\}>\s*\{s\.reply\.open\}/);
    expect(en.reply.open).toBe("Airline replied?");
  });
});
