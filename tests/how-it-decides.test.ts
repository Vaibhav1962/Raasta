// The "How it decides" page follows one real sample through six steps. Every figure on it must equal what the
// code that does the work says, and the sentences about the code must be true of the code.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkLetter } from "../checker/check";
import { decide, defaultRules } from "../rules";
import { passTiles } from "../web/src/lib/boardLines";
import { summarize } from "../web/src/lib/departures";
import { PROVIDER } from "../web/src/lib/extract";
import { walkthrough } from "../web/src/lib/howItDecides";
import { buildLetter } from "../web/src/lib/letter";
import { runSample, sampleList } from "../web/src/lib/samples";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

const today = { y: 2026, m: 12, d: 18 };
const read = (p: string) => readFileSync(p, "utf8");
const langs = [
  { lang: "en", s: en },
  { lang: "hi", s: hi },
] as const;

describe("the walkthrough's figures are the code's own", () => {
  for (const { lang, s } of langs) {
    it(`(${lang}) facts, rules, clauses, checker counts and answer equal their sources`, () => {
      const w = walkthrough(today, lang, s)!;
      expect(w).not.toBeNull();
      const run = runSample(sampleList()[0]!, today);
      expect(w.run.message).toBe(run.message);
      if (run.decision.status !== "ok") throw new Error("sample not ok");

      // The engine's answer is the one the page shows.
      expect(w.run.decision).toEqual(decide(run.facts, defaultRules));

      // Step 2: each fact shown is the form's value, and it says whether the message or the passenger gave it.
      const byKey = Object.fromEntries(w.facts.map((f) => [f.key, f]));
      expect(byKey.flightNumber!.value).toBe(run.facts.flightNumber);
      expect(byKey.reason!.value).toBe(run.facts.reason);
      for (const f of w.facts) expect(f.source).toBe(run.sources[f.key] ?? "entered");
      expect(byKey.arr!.source).toBe("entered");

      // Step 3: the rules file's own version and counts, and the clauses the outcome really cites.
      const clauses = Object.values(defaultRules.clauses);
      expect(w.rules.version).toBe(defaultRules._meta.rules_version);
      expect(w.rules.clauses).toBe(clauses.length);
      expect(w.rules.verified).toBe(clauses.filter((c) => c.verified).length);
      const cited = new Set(run.decision.entitlements.flatMap((e) => e.clauses.map((c) => c.id)));
      expect(new Set(w.rules.used)).toEqual(cited);
      for (const id of w.rules.used) expect(defaultRules.clauses[id], id).toBeDefined();

      // Step 4: the engine's own reasons, the same lines the result screen gives under Why.
      expect(w.engineLines).toEqual(summarize(run.form, run.decision, lang, s).view.why);

      // Step 5: the counts are the checker's, run on the letter the claim screen builds.
      const letterFor = { outcome: run.decision, facts: run.facts, rules: defaultRules, airline: run.form.airline, from: run.form.from.trim(), to: run.form.to.trim(), name: "Sample Passenger" };
      const direct = checkLetter({ text: buildLetter(letterFor), outcome: run.decision, facts: run.facts, rules: defaultRules, route: { from: letterFor.from, to: letterFor.to }, allowedDurations: [15 * 1440] });
      expect(w.checker).toEqual({ ok: direct.ok, numbers: direct.numbers.checked, quotes: direct.quotes.checked, citations: direct.citations.checked });
      expect(w.checker.ok).toBe(true);

      // Step 6: the pass's own tiles and words.
      const { view } = summarize(run.form, run.decision, lang, s);
      expect(w.answer.tiles).toEqual(passTiles(view, s));
      expect(w.answer.condition).toBe(view.passCondition);
    });
  }

  it("the sample is the first one on the start screen: a late cancellation, with its condition open", () => {
    const w = walkthrough(today, "en", en)!;
    expect(w.run.decision.event).toBe("cancellation");
    expect(w.answer.tiles).toEqual(["Conditional", "Up to ₹10,000"]);
    expect(w.rules.used).toEqual(expect.arrayContaining(["3.3.2", "1.4", "1.5"]));
  });
});

describe("the sentences about the code are true of the code", () => {
  it("'no AI model is used in this version' holds: the provider is none", () => {
    expect(PROVIDER).toBe("none");
    expect(en.how.message.what).toMatch(/No AI model is used in this version/);
    expect(hi.how.message.what).toMatch(/AI/);
  });

  it("'the letter is always the standard one' holds: nothing offers the checker a model-written candidate", () => {
    const callers = ["web/src/screens/Claim.tsx", "web/src/ui/ClaimPreview.tsx", "web/src/screens/Followup.tsx", "web/src/screens/ReasonRequest.tsx"].map(read).join("\n");
    expect(callers).not.toMatch(/chooseLetter\([^)]*,\s*\w+\)/);
  });

  it("'draft rules' is said only while some clause is unverified, and 'all checked' only when every one is", () => {
    const some = Object.values(defaultRules.clauses).some((c) => !c.verified);
    const page = read("web/src/screens/HowItDecides.tsx");
    expect(page).toMatch(/w\.rules\.verified < w\.rules\.clauses \? h\.rules\.draft : h\.rules\.checked/);
    expect(some).toBe(Object.values(defaultRules.clauses).some((c) => c.verified === false));
    expect(en.result.unverified).toMatch(/not yet verified|Draft rules/i);
  });

  it("'a test requires the two to give the same answer' holds: such a test exists", () => {
    expect(read("tests/decide-remote.test.ts")).toMatch(/equals the browser engine/);
    expect(read("tests/properties.test.ts")).toMatch(/browser engine and the \/decide handler agree/);
  });

  it("the page has six steps, in the order message, facts, rules, engine, checker, answer", () => {
    const page = read("web/src/screens/HowItDecides.tsx");
    const order = ["h.message.title", "h.facts.title", "h.rules.title", "h.engine.title", "h.checker.title", "h.answer.title"].map((k) => page.indexOf(k));
    expect(order.every((i) => i > -1)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(page.match(/step\(\d\)/g)).toHaveLength(6);
  });

  it("every string is present in both languages, with the same placeholders", () => {
    const flat = (o: Record<string, unknown>, p = ""): Record<string, string> =>
      Object.entries(o).reduce((acc, [k, v]) => (typeof v === "string" ? { ...acc, [`${p}${k}`]: v } : { ...acc, ...flat(v as Record<string, unknown>, `${p}${k}.`) }), {});
    const a = flat(en.how);
    const b = flat(hi.how);
    expect(Object.keys(b).sort()).toEqual(Object.keys(a).sort());
    for (const k of Object.keys(a)) expect(b[k]!.match(/\{\w+\}/g)?.sort() ?? [], k).toEqual(a[k]!.match(/\{\w+\}/g)?.sort() ?? []);
  });
});

describe("reachable from the footer and from the result page", () => {
  it("has a route, a footer link and a link on the result screen", () => {
    expect(read("web/src/App.tsx")).toMatch(/path="\/how"/);
    expect(read("web/src/ui/Shell.tsx")).toMatch(/<Link to="\/how" className="foot__link">/);
    expect(read("web/src/screens/Result.tsx")).toMatch(/<Link to="\/how" className="how-link">/);
  });

  it("uses square corners and existing tokens only", () => {
    const css = read("web/src/screens/how.css");
    expect(css).not.toMatch(/border-radius|box-shadow|#[0-9a-f]{3,6}\b/i);
  });
});
