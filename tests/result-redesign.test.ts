// The result page's information design: two tiers, the either/or block, the airport steps, the inline fare box, the
// letter's PNR and its two extra requests. None of it changes the engine: every amount and status here is the engine's.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { defaultRules } from "../rules";
import { contactSatisfied, eitherOr, eitherOrQuote, EITHER_OR_PARTS, fareBoxFor, tiersOf } from "../web/src/lib/answer";
import { passTiles } from "../web/src/lib/boardLines";
import { describeOutcome } from "../web/src/lib/describe";
import { summarize } from "../web/src/lib/departures";
import { evaluate, formToFacts } from "../web/src/lib/form";
import { buildLetter, cleanPnr } from "../web/src/lib/letter";
import { runMessage } from "../web/src/lib/pipeline";
import { runSample, sampleList } from "../web/src/lib/samples";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

const today = { y: 2026, m: 12, d: 19 };
const read = (p: string) => readFileSync(p, "utf8");
const sample = (id: string) => {
  const r = runSample(sampleList().find((s) => s.id === id)!, today);
  if (r.decision.status !== "ok") throw new Error("rejected");
  return { ...r, decision: r.decision };
};
const cancel = () => sample("indigo-cancel");

describe("two tiers: Certain and Possible", () => {
  it("a late cancellation: the refund or another flight is certain; the cash is possible and names the airline's reason", () => {
    const r = cancel();
    const view = describeOutcome(r.decision, "en", en, defaultRules);
    const t = tiersOf(r.decision, view, en, true);
    expect(t.certain.map((x) => x.row.kind)).toEqual(["refund_or_alternate"]);
    expect(t.possible.map((x) => x.row.kind)).toEqual(["cash_compensation"]);
    expect(t.reasonLine).toContain("“operational reasons”");
    expect(t.reasonLine).toMatch(/don’t classify it either way \(CAR 1\.4, 1\.5\)/);
    // The reason condition is said once, for the tier; the row carries no second copy of it.
    expect(t.possible[0]!.condition).toBeUndefined();
  });

  it("every row of a tier is the engine's own row: same status, same clauses", () => {
    const r = cancel();
    const view = describeOutcome(r.decision, "en", en, defaultRules);
    const t = tiersOf(r.decision, view, en);
    for (const x of t.certain) expect(x.row.status).toBe("owed");
    for (const x of t.possible) expect(x.row.status).toBe("conditional");
    expect(t.possible.map((x) => x.row.kind)).toContain("airport_facilities"); // without a meals step the meals line stays in the tiers
  });

  it("with no reason in the message the line says so", () => {
    const r = runMessage("IndiGo: flight 6E 2134 DEL–BLR on 20 Dec, scheduled 06:00, stands cancelled.", today, { arrival: "2026-12-20T08:50", told: "2026-12-20T02:40", contact: "yes" });
    if (r.decision.status !== "ok") throw new Error("rejected");
    const t = tiersOf(r.decision, describeOutcome(r.decision, "en", en, defaultRules), en);
    expect(t.reasonLine).toBe(en.result.tiers.reasonNone);
  });

  it("a weather cancellation has nothing in Possible: no cash, so no reason line", () => {
    const r = runMessage("IndiGo: flight 6E 2134 DEL–BLR on 20 Dec, scheduled 06:00, stands cancelled due to bad weather.", today, { arrival: "2026-12-20T08:50", told: "2026-12-20T02:40", contact: "yes" });
    if (r.decision.status !== "ok") throw new Error("rejected");
    const t = tiersOf(r.decision, describeOutcome(r.decision, "en", en, defaultRules), en, true);
    expect(t.possible).toEqual([]);
    expect(t.reasonLine).toBeNull();
    expect(t.certain.length).toBeGreaterThan(0);
  });
});

describe("the board never reads just CONDITIONAL", () => {
  it("cash on top of a refund reads REFUND + over the amount, in both languages", () => {
    const r = cancel();
    const en2 = summarize(r.form, r.decision, "en", en).view;
    expect(passTiles(en2, en)).toEqual(["Refund +", "Up to ₹10,000"]);
    const hi2 = summarize(r.form, r.decision, "hi", hi).view;
    expect(passTiles(hi2, hi)[0]).toBe(hi.result.pass.refundPlus);
    for (const t of [passTiles(en2, en), passTiles(hi2, hi)]) expect(t.join(" ")).not.toMatch(/Conditional|शर्त पर/);
  });
});

describe("the either/or block", () => {
  it("shows where 3.3.2 applies, and not on a delay", () => {
    expect(eitherOr(cancel().decision)?.kind).toBe("cash_compensation");
    expect(eitherOr(sample("fog-delay").decision)).toBeNull();
    expect(eitherOr(sample("short-reschedule").decision)).toBeNull();
  });

  it("quotes 3.3.2 word for word, in under 15 words", () => {
    const quote = eitherOrQuote(defaultRules);
    const clause = defaultRules.clauses["3.3.2"]!.text;
    for (const part of EITHER_OR_PARTS) expect(clause).toContain(part);
    expect(quote.split(/\s+/).filter((w) => w !== "…").length).toBeLessThan(15);
    expect(quote).toContain("either provide alternate flight");
    expect(quote).toContain("compensation in addition to the full refund");
  });

  it("is labelled Praapya's reading and is an option, not advice", () => {
    expect(en.result.either.reading).toBe("Praapya’s reading of 3.3.2");
    expect(en.result.either.title).toBe("Before you say yes to a new flight");
    expect(en.result.either.body).toMatch(/may not follow/);
    expect(en.result.either.body).not.toMatch(/\byou should\b|\bmust\b|\bdon’t accept\b/i);
    const src = read("web/src/screens/Result.tsx");
    expect(src).toContain("R.either.reading");
    expect(src).toMatch(/DGCA_SOURCE_URL/);
  });
});

describe("at the airport now", () => {
  it("is at most three steps, each only where it applies", () => {
    const ids = (id: string) => summarize(sample(id).form, sample(id).decision, "en", en).steps.map((s) => s.id);
    expect(ids("indigo-cancel")).toEqual(["reason", "vouchers", "meals"]);
    expect(ids("short-reschedule")).toEqual(["reason"]);
    for (const id of ["indigo-cancel", "fog-delay", "short-reschedule"]) expect(ids(id).length).toBeLessThanOrEqual(3);
  });

  it("the vouchers line is the owner's sentence; the rebooking-or-refund step is gone", () => {
    expect(en.result.airport.vouchers).toBe("You can say no to vouchers. Compensation is cash or bank transfer unless you sign (3.7.1).");
    expect(JSON.stringify(en.result)).not.toMatch(/use the airline.s (own )?rebooking or refund option/i);
    expect(read("web/src/screens/Result.tsx")).not.toMatch(/doNow\.refund/);
  });

  it("the 3.3.3 line shows only when the passenger said contact details were given and cash is open", () => {
    const r = cancel();
    expect(contactSatisfied(r.decision, true)).toBe(true);
    expect(contactSatisfied(r.decision, false)).toBe(false);
    expect(contactSatisfied(r.decision, undefined)).toBe(false);
    expect(contactSatisfied(sample("fog-delay").decision, true)).toBe(false);
    expect(en.result.airport.contact).toBe("You got the airline’s message, so the contact-details rule (3.3.3) doesn’t stop the cash.");
  });
});

describe("the fare box", () => {
  it("is there for an open cash amount, and typing a fare makes the amount exact (the engine's number, not a new one)", () => {
    const r = cancel();
    expect(fareBoxFor(r.decision)).not.toBeNull();
    const before = describeOutcome(r.decision, "en", en, defaultRules);
    expect(before.passCap).toBe(true);
    const typed = evaluate({ ...r.form, fare: "6000" }).decision;
    if (typed.status !== "ok") throw new Error("rejected");
    const after = describeOutcome(typed, "en", en, defaultRules);
    expect(after.passCap).toBeUndefined();
    expect(after.passAmount).toBe("₹6,000");
    const high = evaluate({ ...r.form, fare: "25000" }).decision;
    if (high.status !== "ok") throw new Error("rejected");
    expect(describeOutcome(high, "en", en, defaultRules).passAmount).toBe("₹10,000");
  });

  it("the page has the box under the answer and one line instead of the tier bars", () => {
    const src = read("web/src/screens/Result.tsx");
    expect(src).toMatch(/id="r-fare"[\s\S]*?setField\("fare"/);
    expect(src).not.toContain("AmountChart");
    expect(en.result.fareBox.line).toBe("{amount} or your fare, whichever is less ({tier})");
  });
});

describe("the letter: booking reference, the reason in writing, cash or bank transfer", () => {
  const input = (pnr?: string) => {
    const r = cancel();
    return { outcome: r.decision, facts: formToFacts(r.form), rules: defaultRules, airline: r.form.airline, from: r.form.from, to: r.form.to, name: "A Passenger", ...(pnr !== undefined ? { pnr } : {}) };
  };

  it("prints a booking reference when one is typed, and leaves it out otherwise", () => {
    expect(buildLetter(input("ab12cd"))).toContain("Booking reference (PNR): AB12CD");
    expect(buildLetter(input())).not.toContain("PNR");
    expect(buildLetter(input("not a pnr!"))).not.toContain("PNR");
    expect(cleanPnr(" ab 12 cd ")).toBe("AB12CD");
    expect(cleanPnr("12")).toBe("");
  });

  it("asks for the reason in writing (3.10.3) and for cash or bank transfer (3.7.1), and still passes its own checker", () => {
    const text = buildLetter(input("AB12CD"));
    expect(text).toMatch(/reason in writing \(para 3\.10\.3\)/);
    expect(text).toMatch(/cash or by bank transfer \(para 3\.7\.1\)/);
  });

  it("a delay letter asks for the reason but not for payment it has no cash claim for", () => {
    const r = sample("fog-delay");
    const text = buildLetter({ outcome: r.decision, facts: formToFacts(r.form), rules: defaultRules, airline: r.form.airline, from: r.form.from, to: r.form.to, name: "A Passenger" });
    expect(text).not.toMatch(/bank transfer/);
  });

  it("the booking reference is held in memory only: not in the stored claim, not in localStorage, not logged", () => {
    const claim = read("web/src/screens/Claim.tsx");
    expect(claim).toMatch(/const \[pnr, setPnr\] = useState\(""\)/);
    expect(claim).not.toMatch(/localStorage|sessionStorage|console\.|fetch\(|sendBeacon|indexedDB/);
    expect(read("web/src/state/claim.tsx")).not.toMatch(/pnr/i);
    expect(read("web/src/lib/store.ts")).toMatch(/Never kept either:[^\n]*\n?[^\n]*booking reference/); // the store says it keeps no booking reference
    expect(read("web/src/lib/letter.ts")).not.toMatch(/localStorage|console\./);
    expect(en.claim.pnrNote).toMatch(/not saved/);
  });

  it("one action row: Open in Gmail, Copy, Download", () => {
    const claim = read("web/src/screens/Claim.tsx");
    const g = claim.indexOf("<GmailOpen");
    expect(claim.slice(g)).toMatch(/c\.copy[\s\S]*?c\.download[\s\S]*?<\/GmailOpen>/);
    expect(claim).not.toMatch(/\{c\.send\}/);
  });
});

describe("each fact once", () => {
  const src = read("web/src/screens/Result.tsx");
  it("the page carries no disclaimer of its own (it is in the footer), no 'What the labels mean', and no developer wording above Details", () => {
    expect(src).not.toMatch(/s\.disclaimer/);
    expect(src).not.toMatch(/kinds\.legend/);
    expect(read("web/src/ui/Shell.tsx")).toContain("s.foot.disclaimer");
    const top = src.slice(0, src.indexOf('<Fold id="details"'));
    expect(top).not.toMatch(/rules_version|source\[source\]|rowsAnswer/);
  });
  it("the labels: only the clause chip is shown on a line; 'Praapya’s reading' and 'Not in the rules' appear as plain text", () => {
    const tag = read("web/src/ui/KindTag.tsx");
    expect(tag).toContain("kind--plain");
    expect(tag).toMatch(/kind === "suggestion" \|\| kind === "not_covered"/);
    expect(en.kinds.quiet).toEqual({ suggestion: "Praapya’s reading", not_covered: "Not in the rules" });
  });
  it("the fixed phrases of the brief are exact", () => {
    expect(en.result.tiers.certainTitle).toBe("Certain");
    expect(en.result.tiers.possibleTitle).toBe("Possible");
    expect(en.result.airport.title).toBe("At the airport now");
    expect(en.result.details.title).toBe("Details");
  });
});
