// What Praapya covers, as Praapya reads CAR paragraphs 1.1, 1.2 and 1.7 (all three are in the rules file, checked against the
// PDF): a flight with at least one end in India is in scope on any airline, international ones included; a flight with
// neither end in India is not. 3.4.2 is for domestic flights only. Foreign carriers may pay under their own country's rules
// (3.6.1). No rule or amount changes: the same facts give the same amounts as before.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import iata from "../data/iata.json";
import { defaultRules } from "../rules";
import { SCOPE_FIELD, evaluate, problems } from "../web/src/lib/form";
import { buildLetter, check, type LetterInput } from "../web/src/lib/letter";
import { planGmail, recipientFor } from "../web/src/lib/gmail";
import { runMessage } from "../web/src/lib/pipeline";
import { EUR_LEX_261, routeIsInternational, scopeOf } from "../web/src/lib/scope";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

const today = { y: 2026, m: 12, d: 19 };
const ctx = { arrival: "2026-12-21T09:00", told: "2026-12-20T10:00", contact: "yes" as const, checkedIn: "yes" as const };
const cancel = (route: string, airline = "IndiGo", flight = "6E 1101") => `${airline}: Flight ${flight} ${route} on 21 Dec, scheduled 02:10, is cancelled due to operational reasons.`;
const delay = (route: string) => `IndiGo: Flight 6E 1101 ${route} on 21 Dec, scheduled 02:10, is delayed by 7 hours due to technical reasons.`;
const form = (over: Partial<Parameters<typeof scopeOf>[0]> = {}) => ({ from: "Delhi", to: "Mumbai", domestic: "" as const, airline: "IndiGo", ...over });
/** The message through the pipeline; an airline the parser cannot read is typed in, as the passenger would on the confirm screen. */
const run = (msg: string, over: { airline?: string; flightNumber?: string } = {}) => {
  const r = runMessage(msg, today, ctx);
  const form = { ...r.form, ...over };
  return { ...r, form, ...evaluate(form) };
};
const entitlements = (msg: string, over: { airline?: string; flightNumber?: string } = {}) => {
  const r = run(msg, over);
  if (r.decision.status !== "ok") throw new Error(`not ok: ${msg}`);
  return r.decision.entitlements;
};

describe("the paragraphs the reading rests on are in the rules file, word for word, and verified", () => {
  it("1.1, 1.2 and 1.7", () => {
    const c = defaultRules.clauses;
    expect(c["1.1"]!.text).toContain("international routes to/from India");
    expect(c["1.2"]!.text).toContain("foreign carriers operating to/from India");
    expect(c["1.7"]!.text).toBe("This CAR shall be applicable to all scheduled and non-scheduled operators.");
    expect(c["3.4.2"]!.text).toMatch(/domestic/i);
    expect(c["3.6.1"]!.text).toContain("In the case of foreign carriers");
    for (const id of ["1.1", "1.2", "1.7", "3.4.2", "3.6.1"]) expect(c[id]!.verified, id).toBe(true);
  });
});

describe("what is in scope", () => {
  it("a route inside India is in scope, on any airline, and is not international", () => {
    for (const airline of ["IndiGo", "Air India Express", "Alliance Air", "British Airways", ""]) {
      expect(scopeOf(form({ airline }))).toMatchObject({ inScope: true, reasons: [], international: false, foreignCarrier: false });
    }
  });

  it("a flight to or from India is in scope on any airline: international, by code or by city", () => {
    for (const to of ["LHR", "London", "DXB", "Dubai", "FRA", "JFK"]) {
      for (const airline of ["IndiGo", "British Airways", "Emirates"]) {
        const s = scopeOf(form({ to, airline }));
        expect(s.inScope, `${to} ${airline}`).toBe(true);
        expect(s.reasons).toEqual([]);
        expect(s.international, to).toBe(true);
      }
    }
    expect(scopeOf(form({ from: "Singapore", to: "Delhi" }))).toMatchObject({ inScope: true, international: true });
  });

  it("a flight with neither end in India is out of scope, whoever flies it", () => {
    for (const [from, to] of [["Dubai", "London"], ["Singapore", "Frankfurt"], ["JFK", "LHR"], ["Paris", "Rome"]]) {
      for (const airline of ["IndiGo", "Emirates", ""]) {
        const s = scopeOf(form({ from: from!, to: to!, airline }));
        expect(s.inScope, `${from}-${to}`).toBe(false);
        expect(s.reasons).toEqual(["neither_end_in_india"]);
      }
    }
  });

  it("an airport Praapya does not know is not guessed at: it keeps a flight in scope", () => {
    expect(scopeOf(form({ from: "Dubai", to: "Somewhere" })).inScope).toBe(true);
    expect(scopeOf(form({ from: "", to: "" })).inScope).toBe(true);
    expect(scopeOf(form({ from: "", to: "", domestic: "no" })).inScope).toBe(true);
    expect(scopeOf(form({ from: "", to: "", domestic: "no" })).international).toBe(true);
  });

  it("every airport in the data: from or to Delhi is always in scope; between two abroad is never", () => {
    const airports = iata.airports as Record<string, { country: string }>;
    expect(Object.keys(airports).length).toBeGreaterThan(90);
    const abroad = Object.entries(airports).filter(([, a]) => a.country !== "IN").map(([c]) => c);
    for (const code of Object.keys(airports)) {
      expect(scopeOf(form({ from: "DEL", to: code })).inScope, code).toBe(true);
      expect(scopeOf(form({ from: code, to: "DEL" })).inScope, code).toBe(true);
    }
    for (const a of abroad.slice(0, 20)) for (const b of abroad.slice(0, 20)) expect(scopeOf(form({ from: a, to: b })).inScope, `${a}-${b}`).toBe(false);
  });

  it("the route says whether it is international: true, false, or unknown", () => {
    expect(routeIsInternational({ from: "DEL", to: "LHR" })).toBe(true);
    expect(routeIsInternational({ from: "DEL", to: "BOM" })).toBe(false);
    expect(routeIsInternational({ from: "DEL", to: "" })).toBeUndefined();
    expect(routeIsInternational({ from: "DEL", to: "Somewhere" })).toBeUndefined();
  });
});

describe("the notes: foreign carriers (3.6.1) and the EU or UK", () => {
  it("a carrier that is not an Indian one Praapya knows, on an international flight, gets the 3.6.1 note; an Indian carrier, or a domestic flight, does not", () => {
    expect(scopeOf(form({ to: "LHR", airline: "British Airways" })).foreignCarrier).toBe(true);
    expect(scopeOf(form({ to: "LHR", airline: "Emirates" })).foreignCarrier).toBe(true);
    expect(scopeOf(form({ to: "LHR", airline: "IndiGo" })).foreignCarrier).toBe(false);
    expect(scopeOf(form({ to: "LHR", airline: "इंडिगो" })).foreignCarrier).toBe(false);
    expect(scopeOf(form({ to: "LHR", airline: "" })).foreignCarrier).toBe(false);
    expect(scopeOf(form({ to: "Mumbai", airline: "British Airways" })).foreignCarrier).toBe(false);
  });

  it("the note says what the owner gave, and cites 3.6.1", () => {
    expect(en.scope.foreign).toBe("Foreign airlines may pay under their own country’s rules instead (CAR 3.6.1).");
  });

  it("only a flight that leaves the EU or the UK gets the EU and UK link", () => {
    for (const from of ["LHR", "CDG", "Frankfurt", "Dublin", "Manchester", "Paris"]) expect(scopeOf(form({ from, to: "Delhi" })).euUk, from).toBe(true);
    for (const to of ["LHR", "CDG", "Frankfurt"]) expect(scopeOf(form({ from: "Delhi", to })).euUk, `DEL-${to}`).toBe(false);
    for (const from of ["DXB", "JFK", "SIN", "Zurich", "Istanbul"]) expect(scopeOf(form({ from, to: "Delhi" })).euUk, from).toBe(false);
    expect(scopeOf(form({ from: "Paris", to: "London" })).euUk).toBe(true); // out of scope, and the link is still shown
  });

  it("the words: 'You may also have rights under EU or UK rules', with the link to the Regulation's text", () => {
    expect(en.scope.eu).toBe("You may also have rights under EU or UK rules.");
    expect(EUR_LEX_261).toBe("https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32004R0261");
    const src = readFileSync("web/src/ui/ScopeNotice.tsx", "utf8");
    expect(src.match(/href=\{EUR_LEX_261\} target="_blank" rel="noopener noreferrer"/g)).toHaveLength(2);
  });
});

describe("the engine for flights that are in scope", () => {
  it("DEL to LHR cancelled gives a decision with the same amounts as DEL to BOM cancelled, on IndiGo and on a foreign airline", () => {
    const dom = JSON.stringify(entitlements(cancel("DEL-BOM")).map((e) => [e.kind, e.status, e.ruleId, JSON.stringify(e.facts)]));
    for (const [msg, over] of [[cancel("DEL-LHR"), {}], [cancel("DEL-LHR"), { airline: "Emirates", flightNumber: "EK 512" }]] as const) {
      const intl = entitlements(msg, over);
      // the amounts and statuses are the engine's own; the route is not an input of a cancellation
      const strip = (s: string) => s.replace(/"airline":"[^"]*"/g, "").replace(/"flightNumber":"[^"]*"/g, "");
      expect(strip(JSON.stringify(intl.map((e) => [e.kind, e.status, e.ruleId, JSON.stringify(e.facts)])))).toBe(strip(dom));
      const cash = intl.find((e) => e.kind === "cash_compensation");
      expect(cash, JSON.stringify(over)).toBeDefined();
      expect(JSON.stringify(cash)).toMatch(/10000|10,000|amount/i);
    }
  });

  it("3.4.2 is never offered on an international delay: it is 'not owed', for a domestic reason, whatever the form says", () => {
    const e = entitlements(delay("DEL-LHR")).find((x) => x.kind === "refund_or_alternate")!;
    expect(e.status).toBe("not_owed");
    expect(e.reasons).toEqual(["not_a_domestic_flight"]);
    const f = run(delay("DEL-LHR")).form;
    for (const dom of ["yes", "no", ""] as const) {
      f.domestic = dom;
      const d = evaluate(f).decision;
      if (d.status !== "ok") throw new Error("not ok");
      expect(d.entitlements.find((x) => x.kind === "refund_or_alternate")!.status, `domestic=${dom}`).toBe("not_owed");
    }
  });

  it("on a domestic delay of over 6 hours 3.4.2 is still offered, and a stale 'no' on a route inside India does not remove it", () => {
    const e = entitlements(delay("DEL-BOM")).find((x) => x.kind === "refund_or_alternate")!;
    expect(e.status).toBe("owed");
    const f = run(delay("DEL-BOM")).form;
    f.domestic = "no";
    const d = evaluate(f).decision;
    if (d.status !== "ok") throw new Error("not ok");
    expect(d.entitlements.find((x) => x.kind === "refund_or_alternate")!.status).toBe("owed");
  });

  it("neither end in India: no decision, so no amount, pass or letter can be built", () => {
    for (const route of ["DXB-LHR", "SIN-FRA", "JFK-LHR"]) {
      const r = runMessage(cancel(route), today, ctx);
      expect(r.decision.status, route).toBe("rejected");
      if (r.decision.status !== "rejected") return;
      expect(r.decision.missing).toEqual([]);
      expect(r.decision.invalid).toEqual([{ field: SCOPE_FIELD, reason: expect.any(String) }]);
      expect(JSON.stringify(r.decision)).not.toMatch(/inr|10000|amount/i);
      expect(problems(r.decision, r.form).missing.size).toBe(0);
    }
  });
});

describe("an airline with no sourced address still gets the full answer and letter", () => {
  const input = (airline: string): LetterInput => {
    const r = run(cancel("DEL-LHR"), { airline, flightNumber: "BA 142" });
    if (r.decision.status !== "ok") throw new Error("not ok");
    return { outcome: r.decision, facts: r.facts, rules: defaultRules, airline, from: "Delhi", to: "London", name: "A Passenger" } as unknown as LetterInput;
  };
  it("British Airways: a decision, a letter that passes its own checker, and an empty To with the airline's website unknown", () => {
    const i = input("British Airways");
    const text = buildLetter(i);
    expect(text.length).toBeGreaterThan(200);
    expect(check(i, text).ok).toBe(true);
    expect(recipientFor("British Airways", "customer_care")).toBeNull();
    const p = planGmail({ airline: "British Airways", stage: "customer_care", subject: "s", body: text, sample: false, devTo: "" });
    expect(p.to).toBe("");
    expect(p.recipient).toBeNull();
  });
});

describe("the wording", () => {
  const eng = en.scope;
  const hin = hi.scope;

  it("says what Praapya applies, as its own reading of 1.1, 1.2 and 1.7", () => {
    expect(eng.notice).toMatch(/at least one end in India/);
    expect(eng.notice).toMatch(/Praapya’s reading of CAR paragraphs 1\.1, 1\.2 and 1\.7, not legal advice/);
    expect(eng.international).toMatch(/Praapya’s reading, not legal advice/);
    expect(hin.notice).toMatch(/1\.1, 1\.2 और 1\.7/);
  });

  it("has the same keys in both languages and none is empty", () => {
    expect(Object.keys(hin).sort()).toEqual(Object.keys(eng).sort());
    for (const v of [...Object.values(eng), ...Object.values(hin)]) expect(v.trim().length).toBeGreaterThan(0);
  });

  it("states no amount and no promise: no digit but clause and regulation numbers, no rupee, no euro", () => {
    for (const lang of [eng, hin]) {
      for (const [k, v] of Object.entries(lang)) {
        const text = v.replace(/261\/2004|\b\d\.\d(?:\.\d)?\b|1\.1, 1\.2|6 घंटे|6 hours|Section 3/g, "");
        expect(text, k).not.toMatch(/\d|₹|\bINR\b|\bRs\b|€|euro/i);
      }
    }
    expect(eng.eu).not.toMatch(/entitle|owed|compensation|euro|€|will/i);
  });
});

describe("where the notices are shown", () => {
  const result = readFileSync("web/src/screens/Result.tsx", "utf8");
  const confirm = readFileSync("web/src/screens/Confirm.tsx", "utf8");

  it("the result screen shows the out-of-scope notice before any pass, and the in-scope notes under the title", () => {
    const at = result.indexOf("if (!scope.inScope)");
    expect(at).toBeGreaterThan(0);
    expect(result.slice(at, at + 400)).toMatch(/<ScopeNotice page/);
    expect(result.indexOf("summarize(form, decision")).toBeGreaterThan(at);
    expect(result).toMatch(/<ScopeNotes scope=\{scope\} delay=\{decision\.event === "delay"\} \/>/);
  });

  it("the confirm screen shows the notice where the live answer would be, and lets the passenger on to read it", () => {
    expect(confirm).toMatch(/!scope\.inScope \? \(\s*<ScopeNotice/);
    expect(confirm).toMatch(/disabled=\{decision\.status !== "ok" && scope\.inScope\}/);
    expect(confirm).toMatch(/className=\{scope\.inScope \? "confirm__live-title" : "visually-hidden"\}/);
  });
});

describe("paragraph 3.4.5 is about when the passenger was told of a delay, and nothing else", () => {
  it("is in the rules file verbatim; wherever the app's own wording names it, the sentence is about being told, never about the cause", () => {
    expect(defaultRules.clauses["3.4.5"]!.text).toBe("The burden of proof concerning the questions as to whether and when the passenger has been informed of the delay of the flight shall rest with the operating airline.");
    const sources = ["web/src/strings/en.ts", "web/src/strings/hi.ts", "web/src/lib/letter.ts", "web/src/lib/describe.ts", "web/src/lib/doNow.ts", "web/src/lib/card.ts", "web/src/lib/escalation.ts", "rules/engine.ts"];
    for (const f of sources) {
      for (const line of readFileSync(f, "utf8").split("\n").filter((l) => /3\.4\.5/.test(l))) {
        expect(line, `${f}: ${line.trim()}`).toMatch(/told|informed|inform|बताया|सूचित/i);
        expect(line, `${f}: ${line.trim()}`).not.toMatch(/cause|reason|extraordinary|कारण|weather/i);
      }
    }
  });
});
