// The reply reader. Every reply pasted in this file is INVENTED for the test: no real passenger, airline
// message or reference number. Quotes are checked against data/car-m-iv.json, and amounts against the engine.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { defaultRules } from "../rules";
import { describeOutcome } from "../web/src/lib/describe";
import { formToFacts } from "../web/src/lib/form";
import { runMessage } from "../web/src/lib/pipeline";
import { runSample, sampleList } from "../web/src/lib/samples";
import {
  buildFollowUp,
  caseReply,
  CASE_ORDER,
  excerpt,
  hindiSummary,
  MAX_LETTER,
  openCash,
  readReply,
  rulesFor,
  type CaseId,
  type NextRung,
  type ReplyContext,
} from "../web/src/lib/replyReader";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";
import type { LetterInput } from "../web/src/lib/letter";

const today = { y: 2026, m: 12, d: 17 };
const carFile = JSON.parse(readFileSync("data/car-m-iv.json", "utf8")) as { clauses: Record<string, { text: string }> };

function inputFrom(r: ReturnType<typeof runMessage>, airline = "IndiGo"): LetterInput {
  if (r.decision.status !== "ok") throw new Error("rejected");
  return { outcome: r.decision, facts: formToFacts(r.form), rules: defaultRules, airline, from: r.form.from, to: r.form.to, name: "A Passenger" };
}
const sample = (id: string) => inputFrom(runSample(sampleList().find((s) => s.id === id)!, today));
// An invented fog cancellation: the engine finds no cash for it.
const fogCancel = () =>
  inputFrom(
    runMessage("IndiGo: Flight 6E 6115 DEL–BOM on 18 Dec, scheduled 07:40, is cancelled due to dense fog at Delhi.", today, {
      arrival: "2026-12-18T09:50",
      told: "2026-12-18T05:40",
      contact: "yes",
    }),
  );

const ctx = (input: LetterInput, next: NextRung = "nodal_officer", docs: ReplyContext["docs"] = []): ReplyContext => ({ input, next, docs });
const ids = (text: string) => readReply(text).cases.map((c) => c.id);

// ---- INVENTED replies, three or more for each case ----------------------------------------------------
const INVENTED: Record<string, { text: string; expect: CaseId[] }[]> = {
  voucher: [
    { text: "Dear Customer, we are pleased to offer you a travel voucher for your inconvenience.", expect: ["voucher"] },
    { text: "As a gesture we have issued a credit shell valid for 12 months.", expect: ["voucher"] },
    { text: "Aapko future travel ke liye credit milega, voucher email par bhej diya hai.", expect: ["voucher"] },
    { text: "We will add travel credit to your account.", expect: ["voucher"] },
  ],
  extraordinary: [
    { text: "The cancellation was due to extraordinary circumstances beyond our control.", expect: ["extraordinary"] },
    { text: "Flight was cancelled because of bad weather at the airport and ATC restrictions.", expect: ["extraordinary"] },
    { text: "Your flight was affected by a technical issue with the aircraft.", expect: ["extraordinary"] },
    { text: "Yeh hamare control se bahar tha, mausam kharab tha.", expect: ["extraordinary"] },
    { text: "A security alert at the airport caused the delay.", expect: ["extraordinary"] },
  ],
  refund_only: [
    { text: "Your refund has been processed to the original payment method.", expect: ["refund_only"] },
    { text: "We have initiated the fare difference refund, it will reflect in 7 days.", expect: ["refund_only"] },
    { text: "Aapke paise wapas kar diye gaye hain.", expect: ["refund_only"] },
  ],
  documents: [
    { text: "Kindly share your boarding pass and PNR to process the request.", expect: ["documents"] },
    { text: "Please send your bank details and a cancelled cheque.", expect: ["documents"] },
    { text: "We need a copy of your ID proof and boarding pass.", expect: ["documents"] },
    { text: "Apna boarding pass bhej dijiye.", expect: ["documents"] },
  ],
  rejection: [
    { text: "We regret to inform you that your claim cannot be accepted.", expect: ["rejection"] },
    { text: "We are unable to process this request at this time.", expect: ["rejection"] },
    { text: "You are not eligible for compensation under our policy.", expect: ["rejection"] },
    { text: "Aapka claim reject ho gaya hai, eligible nahi hain.", expect: ["rejection"] },
    { text: "We cannot process your claim.", expect: ["rejection"] },
    { text: "We regret that we cannot pay compensation for this flight.", expect: ["rejection"] },
  ],
  mixed: [
    { text: "We regret to inform you that this was due to weather. We have issued a travel voucher instead.", expect: ["extraordinary", "voucher"] },
    { text: "Please send your bank details. Your refund will follow.", expect: ["refund_only", "documents"] },
    { text: "Due to extraordinary circumstances we are unable to pay compensation. A credit shell is available. Please share your PNR.", expect: ["extraordinary", "voucher", "rejection", "documents"] },
  ],
  none: [
    { text: "Thank you for contacting us. Your request has been noted and a ticket number has been generated.", expect: [] },
    { text: "Dear customer, we have received your email and will get back to you.", expect: [] },
    { text: "We regret the inconvenience caused to you.", expect: [] },
    { text: "We regret to inform you that your flight was cancelled.", expect: [] },
    { text: "", expect: [] },
  ],
};

describe("reading a reply (all replies in this file are invented)", () => {
  for (const [group, list] of Object.entries(INVENTED)) {
    describe(group, () => {
      for (const { text, expect: want } of list) {
        it(`${JSON.stringify(text).slice(0, 60)} -> ${want.join(", ") || "no match"}`, () => {
          expect(ids(text)).toEqual(CASE_ORDER.filter((c) => want.includes(c)));
          expect(readReply(text).none).toBe(want.length === 0);
        });
      }
    });
  }

  it("a bare PNR in a reply is a reference, not a request for documents", () => {
    expect(ids("Your PNR is K7QX2M. Your flight was cancelled.")).toEqual([]);
  });

  it("a reply that mentions compensation is not refund-only", () => {
    expect(ids("Your refund is processed. No compensation is payable.")).not.toContain("refund_only");
  });

  it("names which documents were asked for", () => {
    const m = readReply("Kindly share your boarding pass, bank details and a cancelled cheque.").cases.find((c) => c.id === "documents")!;
    expect(m.docs).toEqual(["boarding pass", "bank details", "cancelled cheque"]);
  });

  it("says what kind of cause the words name", () => {
    const kinds = readReply("Weather and a technical fault, plus a security check.").cases[0]!.hits.map((h) => h.kind);
    expect(kinds).toEqual(["weather", "technical", "security"]);
  });
});

describe("showing her own words back", () => {
  const text = "Hello!   We regret to inform you that this was due to WEATHER.\nA   voucher is on its way.";
  it("the excerpt is a piece of exactly what was pasted, with nothing stripped or changed", () => {
    for (const c of readReply(text).cases) {
      for (const h of c.hits) {
        const e = excerpt(text, h);
        const shown = e.before + e.match + e.after;
        expect(text.includes(shown)).toBe(true);
        expect(e.match).toBe(text.slice(h.start, h.end));
      }
    }
  });

  it("a long sentence is shortened around the match, and says so", () => {
    const long = `${"word ".repeat(80)}voucher${" word".repeat(80)}.`;
    const h = readReply(long).cases[0]!.hits[0]!;
    const e = excerpt(long, h, 200);
    expect(e.cutStart && e.cutEnd).toBe(true);
    expect((e.before + e.match + e.after).length).toBeLessThan(260);
    expect(e.match.toLowerCase()).toBe("voucher");
  });
});

describe("what the rules say: every paragraph and quote is in the rules file", () => {
  const inputs = { cancel: sample("indigo-cancel"), fogDelay: sample("fog-delay"), fogCancel: fogCancel() };
  for (const [label, input] of Object.entries(inputs)) {
    for (const id of CASE_ORDER) {
      it(`${id} on ${label}`, () => {
        const r = rulesFor(id, input);
        for (const c of r.clauses) expect(carFile.clauses[c], `clause ${c}`).toBeDefined();
        for (const q of r.quotes) {
          expect(carFile.clauses[q.clauseId]?.text.includes(q.text), `${q.clauseId}: ${q.text}`).toBe(true);
          expect(defaultRules.clauses[q.clauseId]?.text.includes(q.text)).toBe(true);
        }
      });
    }
  }

  it("3.3.4 is quoted only for a cancellation", () => {
    expect(rulesFor("extraordinary", inputs.cancel).clauses).toContain("3.3.4");
    expect(rulesFor("extraordinary", inputs.fogDelay).clauses).not.toContain("3.3.4");
  });

  it("the voucher quote is the paragraph that allows a voucher only with the passenger's signed agreement", () => {
    expect(rulesFor("voucher", inputs.cancel).quotes[0]!.text).toMatch(/signed agreement of the passenger/);
  });

  it("the wording the screen relies on about 1.4 and 1.5 is true of the rules file", () => {
    const t14 = carFile.clauses["1.4"]!.text;
    const t15 = carFile.clauses["1.5"]!.text;
    expect(t14).toMatch(/any other factors that are beyond the control of the airline/); // an open ending, not a closed list
    expect(t15).toMatch(/any other causes that are beyond the control of the airline/);
    expect(t14).toMatch(/could not have been avoided even if all reasonable measures had been taken/);
    expect(`${t14} ${t15}`.toLowerCase()).not.toContain("technical"); // so "technical" is not named
  });

  it("the rules file has no paragraph about which documents an airline may ask for", () => {
    const all = Object.values(carFile.clauses).map((c) => c.text.toLowerCase()).join(" ");
    for (const w of ["boarding pass", "cheque", "identity", "aadhaar", "passport", "bank account"]) expect(all).not.toContain(w);
  });
});

/** Rupee amounts in a text, as numbers. */
const amounts = (t: string) => [...t.matchAll(/(?:Rs\.?|INR|₹)\s?(\d[\d,]*)/gi)].map((m) => Number(m[1]!.replace(/,/g, "")));

describe("what she can reply, and the follow-up letter", () => {
  const cases: Record<string, CaseId[]> = {
    voucher: ["voucher"],
    extraordinary: ["extraordinary"],
    refund_only: ["refund_only"],
    documents: ["documents"],
    rejection: ["rejection"],
    mixed: ["extraordinary", "voucher", "refund_only", "rejection", "documents"],
    none: [],
  };
  const inputs = { cancel: sample("indigo-cancel"), fogDelay: sample("fog-delay"), fogCancel: fogCancel() };

  for (const [label, input] of Object.entries(inputs)) {
    for (const [name, want] of Object.entries(cases)) {
      it(`${name} on ${label}: under 900 characters, passes the checker, no rupee sign`, () => {
        const c = ctx(input, "nodal_officer", ["boarding pass", "bank details", "ID proof", "PNR", "cancelled cheque"]);
        const f = buildFollowUp(want, c);
        expect(f.text.length).toBeLessThanOrEqual(MAX_LETTER);
        expect(f.check.ok, JSON.stringify(f.check)).toBe(true);
        expect(f.text).not.toContain("₹");
        expect(f.text).not.toMatch(/you will win|guarantee/i);
        expect(f.hindi.length).toBe(Math.max(1, want.length));
        for (const h of f.hindi) expect(h).not.toContain("₹");
      });
    }
  }

  it("every amount in a case reply, the letter or the Hindi summary is an amount the engine found", () => {
    for (const input of Object.values(inputs)) {
      const cash = openCash(input);
      const allowed = new Set<number>(cash ? [cash.amount!.inr] : []);
      for (const id of [...CASE_ORDER, "none" as const]) {
        const c = ctx(input, "nodal_officer", ["boarding pass"]);
        for (const out of [caseReply(id, c), caseReply(id, c, true), hindiSummary(id, c)]) for (const a of amounts(out)) expect(allowed.has(a), `${id}: ${a}`).toBe(true);
      }
      const letter = buildFollowUp(CASE_ORDER, ctx(input));
      for (const a of amounts(letter.text)) expect(allowed.has(a)).toBe(true);
    }
  });

  it("refund-only names the engine's amount and its condition when cash is open, and no amount when it is not", () => {
    const open = caseReply("refund_only", ctx(sample("indigo-cancel")));
    const v = describeOutcome(sample("indigo-cancel").outcome, "en", en, defaultRules);
    expect(open).toContain("up to Rs. 10,000");
    expect(v.passAmount).toBe("Up to ₹10,000");
    expect(open).toMatch(/extraordinary circumstances/);
    expect(amounts(caseReply("refund_only", ctx(fogCancel())))).toEqual([]);
  });

  it("a voucher reply cites 3.7.1 only when compensation is in play", () => {
    expect(caseReply("voucher", ctx(sample("indigo-cancel")))).toContain("3.7.1");
    expect(caseReply("voucher", ctx(fogCancel()))).not.toContain("3.7.1");
  });

  it("a rejection names the next rung of the ladder", () => {
    expect(caseReply("rejection", ctx(sample("indigo-cancel"), "appellate_authority"))).toContain("the appellate authority");
    expect(hindiSummary("rejection", ctx(sample("indigo-cancel"), "airsewa"))).toContain("AirSewa");
  });

  it("the letter never quotes the airline's pasted words (the checker reads quotation marks as rule quotes)", () => {
    const f = buildFollowUp(["voucher", "rejection"], ctx(sample("indigo-cancel")));
    expect(f.text).not.toMatch(/[“"]/);
  });
});

describe("no promises, no storage", () => {
  it("no screen string says the passenger will win or is guaranteed anything", () => {
    for (const s of [en.reply, hi.reply]) {
      const flat = JSON.stringify(s);
      expect(flat).not.toMatch(/you will win|guarantee|आप जीतेंगे|गारंटी/i);
    }
  });

  it("the reader and its screen do not store, log or send what was pasted", () => {
    for (const f of ["web/src/lib/replyReader.ts", "web/src/screens/ReplyReader.tsx"]) {
      const src = readFileSync(f, "utf8");
      for (const banned of ["localStorage", "sessionStorage", "indexedDB", "console.", "fetch(", "XMLHttpRequest", "sendBeacon", "setField", "begin("]) expect(src, `${f}: ${banned}`).not.toContain(banned);
    }
  });
});
