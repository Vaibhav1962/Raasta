// Part 2 of the 19 Dec brief: every claim line carries a label (rule, from your message, Praapya's suggestion, evidence, not
// covered), the result has a legend, "What decides it" and "Limits", the counter card says each thing once, and the new
// Hindi is flagged as unreviewed. The same rule is enforced on the rendered screens by `npm run audit` (claim-label).

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { defaultRules } from "../rules";
import { buildCard } from "../web/src/lib/card";
import { CLAIM_KINDS } from "../web/src/lib/claimKind";
import { decidingFacts, whatWouldChange } from "../web/src/lib/decides";
import { describeOutcome } from "../web/src/lib/describe";
import { STEP_KIND } from "../web/src/lib/doNow";
import { fill } from "../web/src/lib/format";
import { runSample, sampleList } from "../web/src/lib/samples";
import { laterEntitlements } from "../web/src/lib/later";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";
import { UNREVIEWED_HI } from "../web/src/strings/unreviewed";

const read = (p: string) => readFileSync(p, "utf8");
const today = { y: 2026, m: 12, d: 17 };
const runs = sampleList().map((s) => runSample(s, today));
const get = (o: unknown, path: string) => path.split(".").reduce<unknown>((a, k) => (a as Record<string, unknown> | undefined)?.[k], o);
const placeholders = (t: string) => [...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();
const leaves = (o: unknown, path = ""): [string, string][] =>
  typeof o === "string" ? [[path, o]] : Array.isArray(o) ? o.flatMap((v, i) => leaves(v, `${path}.${i}`)) : o && typeof o === "object" ? Object.entries(o).flatMap(([k, v]) => leaves(v, path ? `${path}.${k}` : k)) : [];

describe("every displayed claim line has a label", () => {
  it("the five kinds exist, each with a label and a meaning in both languages", () => {
    expect([...CLAIM_KINDS]).toEqual(["rule", "message", "suggestion", "evidence", "not_covered"]);
    for (const s of [en, hi]) for (const k of CLAIM_KINDS) { expect(s.kinds[k].label.length).toBeGreaterThan(2); expect(s.kinds[k].means.length).toBeGreaterThan(10); }
    expect(en.kinds.rule.label).toBe("Rule");
    expect(en.kinds.message.label).toBe("From your message");
    expect(en.kinds.suggestion.label).toBe("Praapya’s suggestion");
    expect(en.kinds.evidence.label).toBe("Evidence");
    expect(en.kinds.not_covered.label).toBe("Not covered");
    expect(en.kinds.suggestion.means).toMatch(/not a rule/);
    expect(en.kinds.not_covered.means).toMatch(/rules file has no paragraph/);
  });
  for (const lang of ["en", "hi"] as const) {
    const s = lang === "en" ? en : hi;
    it(`every "why" line the engine gives for every sample has a valid kind (${lang})`, () => {
      for (const r of runs) {
        if (r.decision.status !== "ok") continue;
        const v = describeOutcome(r.decision, lang, s, defaultRules, laterEntitlements(r.form, r.decision));
        expect(v.whyKinds.length, "one kind per line").toBe(v.why.length);
        expect(v.why.length).toBeGreaterThan(0);
        for (const k of v.whyKinds) expect(CLAIM_KINDS).toContain(k);
      }
    });
  }
  it("a fact from the message is 'message', a comparison with a paragraph is 'rule', and a reason the rules cannot place is 'not_covered'", () => {
    const src = read("web/src/lib/describe.ts");
    expect(src).toMatch(/w\.told, \{ notice[^\n]*"message"\)/);
    expect(src).toMatch(/w\.atLeast : w\.lessThan[^\n]*"rule"\)/);
    expect(src).toMatch(/w\.causeUnclear[^\n]*"not_covered"\)/);
    expect(src).toMatch(/w\.causeUnclearFacilities[^\n]*"not_covered"\)/);
    expect(src).toMatch(/w\.delay, \{ delay[^\n]*"message"\)/);
  });
  it("every airport step has a kind: each rests on a paragraph, so each is a rule", () => {
    expect(Object.keys(STEP_KIND).sort()).toEqual(["meals", "reason", "vouchers"]);
    for (const k of Object.keys(STEP_KIND) as (keyof typeof STEP_KIND)[]) expect(STEP_KIND[k]).toBe("rule");
  });
  it("the result, the counter card and How it decides put a label on every kind of line they show", () => {
    const result = read("web/src/screens/Result.tsx");
    // On the result page the label is quiet: a clause chip shows, and only "Praapya's reading" and "Not in the rules" are written out.
    expect(result).toMatch(/owed-row__status[\s\S]{0,120}<KindTag kind="rule" quiet \/>/);
    expect(result).toContain("<KindTag kind={STEP_KIND[st.id]} quiet />");
    expect((result.match(/<KindTag kind="evidence" quiet \/>/g) ?? []).length).toBe(2);
    expect(result).toMatch(/R\.still\.records\.title[\s\S]{0,80}<KindTag kind="suggestion" quiet \/>/);
    const counter = read("web/src/screens/Counter.tsx");
    expect((counter.match(/<KindTag /g) ?? []).length).toBe(0); // the counter card carries no pills
    const how = read("web/src/screens/HowItDecides.tsx");
    expect((how.match(/<KindTag /g) ?? []).length).toBe(6);
  });
  it("the design audit fails on a claim line without a label, and its self-test checks that it does", () => {
    const audit = read("scripts/design-audit.mjs");
    expect(audit).toContain('add("claim-label"');
    expect(audit).toContain('["claim-label", "claim-unlabelled"]');
    for (const sel of [".owed-row", ".why-list > li", ".donow__step", ".still__item", ".hid__step", ".decides__fact", ".decides__change"]) expect(audit).toContain(sel);
  });
});

describe("legend, What decides it, Limits", () => {
  it("each is a closed fold with its one-line answer in the header", () => {
    const result = read("web/src/screens/Result.tsx");
    expect(result).toMatch(/<Fold id="details" title=\{[^}]+\} answer=\{/);
    const fold = read("web/src/ui/Fold.tsx");
    expect(fold).toContain("<details");
    expect(fold).toContain("fold__answer");
    expect(fold).not.toMatch(/<details[^>]*\bopen\b/);
  });
  it("the labels legend is gone from the result page; the kinds stay in code, and the quiet labels have Hindi", () => {
    const result = read("web/src/screens/Result.tsx");
    expect(result).not.toContain("CLAIM_KINDS.map");
    expect(hi.kinds.unreviewed.length).toBeGreaterThan(10);
    expect(en.kinds.quiet).toEqual({ suggestion: "Praapya’s reading", not_covered: "Not in the rules" });
    expect(hi.kinds.quiet.suggestion).toMatch(/[\u0900-\u097F]/);
    expect(hi.kinds.quiet.not_covered).toMatch(/[\u0900-\u097F]/);
  });
  it("What decides it lists the facts with their origin, and what would change the answer, from the engine", () => {
    for (const r of runs) {
      if (r.decision.status !== "ok") continue;
      const facts = decidingFacts(r.form, r.sources, r.decision, "en", en);
      expect(facts.length).toBeGreaterThan(0);
      for (const f of facts) { expect(f.value.length).toBeGreaterThan(0); expect([null, "message", "entered"]).toContain(f.origin); }
    }
    const cancel = runs.find((r) => r.decision.status === "ok" && r.decision.event === "cancellation")!;
    if (cancel.decision.status !== "ok") throw new Error();
    const facts = decidingFacts(cancel.form, cancel.sources, cancel.decision, "en", en);
    expect(facts.map((f) => f.key)).toEqual(expect.arrayContaining(["reason", "notice", "block", "fare"]));
    expect(facts.find((f) => f.key === "reason")!.origin).toBe("message");
    // a fact she typed is marked as entered, not as read from the message
    const typed = decidingFacts({ ...cancel.form, reason: "ATC strike" }, { ...cancel.sources, reason: "entered" }, cancel.decision, "en", en);
    expect(typed.find((f) => f.key === "reason")).toMatchObject({ value: "ATC strike", origin: "entered" });
    const none = decidingFacts({ ...cancel.form, reason: "" }, {}, cancel.decision, "en", en);
    expect(none.find((f) => f.key === "reason")).toMatchObject({ value: en.decides.notGiven, origin: null });
    const changes = whatWouldChange(cancel.form, cancel.decision, "en", en, []);
    expect(changes.length).toBeGreaterThan(0);
    expect(changes[0]!.cite).toMatch(/3\.3/);
  });
  it("Limits states the rules version and the verified count from the rules file itself", () => {
    const list = Object.values(defaultRules.clauses);
    const verified = list.filter((c) => c.verified).length;
    const answer = fill(en.limits.answer, { version: defaultRules._meta.rules_version, verified, total: list.length });
    expect(answer).toContain(defaultRules._meta.rules_version);
    expect(answer).toContain(`${verified} of ${list.length}`);
    expect(read("web/src/screens/Result.tsx")).toContain("clauseList.filter((c) => c.verified).length");
    expect(en.limits.scope).toMatch(/at least one end in India/);
    expect(en.limits.advice).toMatch(/not legal advice/); // kept in the strings; the page says it once, in the footer
    expect(en.limits.notCovered.length).toBeGreaterThanOrEqual(3);
    expect(read("web/src/screens/Result.tsx")).toMatch(/notCovered\.map[\s\S]{0,200}<KindTag kind="not_covered" quiet \/>/);
  });
  it("a clause chip opens the exact clause sentence and says whether it is verified or draft", () => {
    const p = read("web/src/ui/ProofPanel.tsx");
    expect(p).toContain("proof__text");
    expect(p).toMatch(/c\.verified \? p\.verified : p\.unverified/);
    expect(en.result.proof.unverified).toMatch(/not yet verified|draft|unverified/i);
  });
});

describe("the counter card says each thing once", () => {
  const counter = read("web/src/screens/Counter.tsx");
  const comp = read("web/src/ui/CounterCard.tsx");
  it("the clause has one citation line, English only, inside one fold per card", () => {
    const card = buildCard(runs[0]!.decision as never, "6E 2134", defaultRules);
    const quoted = card.asks.filter((a) => a.quote);
    expect(quoted.length).toBeGreaterThan(0);
    expect((comp.match(/ask__cite/g) ?? []).length).toBe(1);
    expect(comp).toContain("s.card.showClause");
  });
  it("the card carries no Rule pill and no 'From your message' tag", () => {
    expect(counter).not.toContain("KindTag");
    expect(comp).not.toContain("KindTag");
    expect(comp).not.toContain("kind=");
  });
  it("the fare box sits inside the facts zone beside the amount, and not below the card", () => {
    const facts = comp.slice(comp.indexOf('className="card__facts"'), comp.indexOf('className="card__asks"'));
    expect(facts).toMatch(/showFare && [\s\S]*card__farebox/);
    expect(counter.slice(counter.indexOf("</article>"))).not.toContain("enterFare");
  });
});

describe("the new Hindi is flagged as unreviewed", () => {
  it("every registered path exists in the Hindi strings, and the new blocks are registered", () => {
    for (const p of UNREVIEWED_HI) expect(get(hi, p), p).toBeDefined();
    for (const p of ["kinds", "decides", "limits", "how.aws", "privacy"]) expect(UNREVIEWED_HI).toContain(p);
  });
  it("every new Hindi string is real Hindi (Devanagari) and keeps the placeholders of its English", () => {
    for (const p of ["kinds", "decides", "limits"]) {
      const e = leaves(get(en, p), p);
      const h = new Map(leaves(get(hi, p), p));
      for (const [path, text] of e) {
        const t = h.get(path)!;
        expect(t, path).toBeDefined();
        expect(placeholders(t), path).toEqual(placeholders(text));
        if (!/^kinds\.(rule|message|suggestion|evidence|not_covered)\.label$/.test(path) || true) expect(t, path).toMatch(/[\u0900-\u097F]/);
      }
    }
  });
});
