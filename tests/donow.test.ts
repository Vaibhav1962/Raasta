import { describe, expect, it } from "vitest";
import { defaultRules } from "../rules";
import { checkLetter } from "../checker/check";
import { describeOutcome } from "../web/src/lib/describe";
import { doNowSteps } from "../web/src/lib/doNow";
import { buildReasonRequest, canAskReason, chooseReasonRequest, reasonSubject } from "../web/src/lib/reasonRequest";
import { formToFacts } from "../web/src/lib/form";
import { runSample, sampleList } from "../web/src/lib/samples";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

const today = { y: 2026, m: 12, d: 17 };
const run = (id: string) => {
  const r = runSample(sampleList().find((s) => s.id === id)!, today);
  if (r.decision.status !== "ok") throw new Error("rejected");
  return r;
};
const input = (id: string) => {
  const r = run(id);
  if (r.decision.status !== "ok") throw new Error("rejected");
  return { outcome: r.decision, facts: formToFacts(r.form), rules: defaultRules, airline: r.form.airline, from: r.form.from, to: r.form.to, name: "A Passenger" };
};
const steps = (id: string) => {
  const r = run(id);
  if (r.decision.status !== "ok") throw new Error("rejected");
  return doNowSteps(r.decision, describeOutcome(r.decision, "en", en, defaultRules)).map((s) => s.id);
};

describe("Do this now: which steps show", () => {
  it("a cancellation that is owed something shows all three, in order", () => {
    expect(steps("indigo-cancel")).toEqual(["refund", "card", "reason"]);
  });

  it("the refund step carries the same title and clause line as the What applies row, not its own words", () => {
    const r = run("indigo-cancel");
    if (r.decision.status !== "ok") throw new Error("rejected");
    const v = describeOutcome(r.decision, "en", en, defaultRules);
    const step = doNowSteps(r.decision, v).find((s) => s.id === "refund");
    const row = v.rows.find((x) => x.kind === "refund_or_alternate")!;
    expect(step).toMatchObject({ title: row.title, cite: row.cite });
    expect(row.cite).toMatch(/^CAR 3\./);
  });

  it("the fog delay sample has nothing open (meals not owed for fog, refund and hotel not yet at 4 h 30), so the section is empty", () => {
    expect(steps("fog-delay")).toEqual([]);
  });

  it("the 20-minute reschedule owes nothing, so the section is empty", () => {
    expect(steps("short-reschedule")).toEqual([]);
  });

  it("a denied boarding gets no reason message: CAR 3.10.3 speaks of cancellations and delays only", () => {
    const o = run("indigo-cancel").decision;
    if (o.status !== "ok") throw new Error("rejected");
    expect(canAskReason({ ...o, event: "denied_boarding" })).toBe(false);
  });
});

describe("the short message that asks for the reason in writing", () => {
  it("passes the checker, quotes CAR 3.10.3 exactly and contains no rupee amount", () => {
    for (const id of ["indigo-cancel", "fog-delay"]) {
      const i = input(id);
      const c = chooseReasonRequest(i);
      expect(c.check.ok, id + JSON.stringify(c.check)).toBe(true);
      expect(c.check.quotes.checked).toBeGreaterThanOrEqual(1);
      expect(c.text).toMatch(/para 3\.10\.3/);
      expect(c.text).not.toMatch(/₹|Rs\.?\s?\d/);
      const clause = defaultRules.clauses["3.10.3"]!.text;
      const quoted = c.text.match(/“Airline counters[^”]+”/)![0].slice(1, -1);
      expect(clause).toContain(quoted);
    }
  });

  it("asks for the reason; it does not claim a right to a written reason that the CAR text does not give", () => {
    const text = buildReasonRequest(input("indigo-cancel"));
    expect(text).toContain("Please tell me in writing the reason for this cancellation.");
    expect(text).not.toMatch(/entitled to a written|must give .* in writing|right to .* in writing/i);
  });

  it("the checker would stop an altered quote", () => {
    const i = input("indigo-cancel");
    const bad = buildReasonRequest(i).replace("shall disseminate", "shall always pay");
    expect(checkLetter({ text: bad, outcome: i.outcome, facts: i.facts, rules: i.rules }).ok).toBe(false);
  });

  it("has a subject with the flight and date", () => {
    expect(reasonSubject(input("indigo-cancel"))).toMatch(/^Reason for flight 6E \d+, /);
  });
});

describe("Do this now strings", () => {
  it("exist in both languages with the same keys", () => {
    expect(Object.keys(hi.result.doNow)).toEqual(Object.keys(en.result.doNow));
    expect(Object.keys(hi.reason)).toEqual(Object.keys(en.reason));
    for (const k of ["refund", "card", "reason"] as const) expect(Object.keys(hi.result.doNow[k]).sort()).toEqual(Object.keys(en.result.doNow[k]).sort());
  });

  it("carry no rupee amount, which only the engine may produce", () => {
    expect(JSON.stringify(en.result.doNow)).not.toMatch(/₹|\bRs\b|\d{3,}/);
    expect(JSON.stringify(hi.result.doNow)).not.toMatch(/₹|\bRs\b|\d{3,}/);
  });
});

import { clausesInUse } from "../scripts/clauses-in-use.mjs";
import { REASON_CLAUSE } from "../web/src/lib/reasonRequest";
import { stepClausesVerified, STEP_CLAUSES } from "../web/src/lib/doNow";

describe("clause 3.10.3 is on the owner's list to verify", () => {
  it("the reason message quotes it, and the list of clauses in use names it with the files that use it", () => {
    expect(REASON_CLAUSE).toBe("3.10.3");
    const row = clausesInUse().find((r) => r.id === "3.10.3");
    expect(row).toBeDefined();
    expect(row!.usedIn).toContain("web/src/lib/reasonRequest.ts");
    expect(row!.verified).toBe(true);
  });

  it("every clause in the list exists in the rules file", () => {
    for (const r of clausesInUse()) expect(defaultRules.clauses[r.id], r.id).toBeDefined();
  });

  it("the Do-this-now steps count as verified only when 3.10.3 is verified; steps without a clause of their own never block", () => {
    const withReason = [{ id: "reason" as const }];
    expect(STEP_CLAUSES.reason).toEqual(["3.10.3"]);
    expect(stepClausesVerified(withReason, defaultRules)).toBe(true);
    const unverified = { ...defaultRules, clauses: { ...defaultRules.clauses, "3.10.3": { ...defaultRules.clauses["3.10.3"]!, verified: false } } };
    expect(stepClausesVerified(withReason, unverified)).toBe(false);
    expect(stepClausesVerified([{ id: "card" as const }], defaultRules)).toBe(true);
    expect(stepClausesVerified([], defaultRules)).toBe(true);
  });
});
