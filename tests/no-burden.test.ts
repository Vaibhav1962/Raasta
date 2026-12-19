// The engine's condition for cash after a cancellation is worded as "unless the reason is one of the extraordinary
// circumstances (CAR 1.4, 1.5)". Nothing on screen, in a claim letter or in a follow-up letter may say the airline
// must show, prove or justify anything: the rules file does not say that, so Praapya does not either.

import { describe, expect, it } from "vitest";
import { defaultRules } from "../rules";
import { describeOutcome } from "../web/src/lib/describe";
import { formToFacts } from "../web/src/lib/form";
import { buildLetter, type LetterInput } from "../web/src/lib/letter";
import { runMessage } from "../web/src/lib/pipeline";
import { runSample, sampleList } from "../web/src/lib/samples";
import { buildFollowUp, CASE_ORDER, caseReply, hindiSummary } from "../web/src/lib/replyReader";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

const today = { y: 2026, m: 12, d: 17 };
const EN_CONDITION = "unless the reason is one of the extraordinary circumstances (CAR 1.4, 1.5)";
const HI_CONDITION = "जब तक कारण असाधारण परिस्थितियों (CAR 1.4, 1.5) में से एक न हो";

function inputFrom(r: ReturnType<typeof runMessage>): LetterInput {
  if (r.decision.status !== "ok") throw new Error("rejected");
  return { outcome: r.decision, facts: formToFacts(r.form), rules: defaultRules, airline: "IndiGo", from: r.form.from, to: r.form.to, name: "A Passenger" };
}
const cancelled = () => inputFrom(runSample(sampleList()[0]!, today));

// Phrases that would put a burden on the airline. "you rely on" in a request for reasons is not one of these.
const BURDEN_EN = [
  /\b(must|has to|have to|needs? to|obliged to|required to|should)\s+(show|prove|demonstrate|justify|establish)\b/i,
  /\b(airline|you|they)\s+(shows?|proves?|can show|can prove|cannot show|can['’]t show|cannot prove|can['’]t prove)\b/i,
  /\bunless\s+(the airline|you)\s+(show|prove|can)/i,
  /\b(burden|onus)\b/i,
];
const BURDEN_HI = [/साबित/, /सिद्ध/, /प्रमाणित/, /दिखा(ए|ना|नी)\s*न\s*कर/];

function strings(node: unknown, path = ""): { path: string; text: string }[] {
  if (typeof node === "string") return [{ path, text: node }];
  if (Array.isArray(node)) return node.flatMap((n, i) => strings(n, `${path}[${i}]`));
  if (node && typeof node === "object") return Object.entries(node).flatMap(([k, v]) => strings(v, path ? `${path}.${k}` : k));
  return [];
}

describe("the engine's condition wording", () => {
  it("English and Hindi say the reason is one of the extraordinary circumstances, with the clause numbers", () => {
    expect(en.result.conditions.unless_extraordinary_circumstances).toBe(EN_CONDITION);
    expect(hi.result.conditions.unless_extraordinary_circumstances).toBe(HI_CONDITION);
  });

  it("the old id and the old wording are gone", () => {
    const all = [...strings(en), ...strings(hi)].map((s) => s.text).join("\n");
    expect(all).not.toMatch(/unless the airline shows/i);
    expect(all).not.toMatch(/airline_cannot_show/);
    expect(all).not.toContain("साबित न कर दे");
  });

  it("the result for the sample cancellation carries the new condition, and the amount is unchanged", () => {
    const i = cancelled();
    const v = describeOutcome(i.outcome, "en", en, defaultRules);
    expect(v.passCondition).toContain(EN_CONDITION);
    const hv = describeOutcome(i.outcome, "hi", hi, defaultRules);
    expect(hv.passCondition).toContain(HI_CONDITION);
    const cash = i.outcome.entitlements.find((e) => e.kind === "cash_compensation")!;
    expect(cash.status).toBe("conditional");
    expect(cash.amount?.inr).toBe(10000);
    expect(cash.clauses.map((c) => c.id)).toEqual(expect.arrayContaining(["3.3.2"]));
  });
});

describe("nothing says the airline must prove anything", () => {
  it("no English screen string on the result or the reply reader", () => {
    for (const s of [...strings(en.result, "result"), ...strings(en.reply, "reply")]) {
      for (const re of BURDEN_EN) expect(s.text, `${s.path}: ${re}`).not.toMatch(re);
    }
  });

  it("no Hindi screen string on the result or the reply reader", () => {
    for (const s of [...strings(hi.result, "result"), ...strings(hi.reply, "reply")]) {
      for (const re of BURDEN_HI) expect(s.text, `${s.path}: ${re}`).not.toMatch(re);
    }
  });

  it("the claim letter uses the new condition and never asks the airline to prove anything", () => {
    const text = buildLetter(cancelled());
    expect(text).toContain("unless the reason is one of the extraordinary circumstances (paras 1.4 and 1.5)");
    expect(text).toContain("up to Rs. 10,000");
    for (const re of BURDEN_EN) expect(text, String(re)).not.toMatch(re);
  });

  it("every follow-up paragraph, alone and all together, in full and short wording", () => {
    const input = cancelled();
    const c = { input, next: "nodal_officer" as const, docs: ["boarding pass" as const, "bank details" as const] };
    const pieces = [...CASE_ORDER, "none" as const].flatMap((id) => [caseReply(id, c), caseReply(id, c, true)]);
    const letters = [...CASE_ORDER.map((id) => buildFollowUp([id], c)), buildFollowUp([...CASE_ORDER], c)].map((f) => f.text);
    for (const text of [...pieces, ...letters]) for (const re of BURDEN_EN) expect(text, String(re)).not.toMatch(re);
    for (const id of [...CASE_ORDER, "none" as const]) for (const re of BURDEN_HI) expect(hindiSummary(id, c)).not.toMatch(re);
    for (const f of letters) expect(f.length).toBeLessThanOrEqual(899);
  });
});
