// The scope notice: what Raasta covers and when it says nothing about an amount. Audit first (the audit's findings are
// recorded in design/scope.md), then the guard: a route that leaves India, or an airline Raasta does not cover, never
// gets an amount from any screen, and says so in English and Hindi with a link to the EU Regulation's own text.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import iata from "../data/iata.json";
import { SCOPE_FIELD, evaluate, formFromParsed, problems } from "../web/src/lib/form";
import { runMessage } from "../web/src/lib/pipeline";
import { parseMessage } from "../web/src/lib/parseMessage";
import { EUR_LEX_261, scopeOf } from "../web/src/lib/scope";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

const today = { y: 2026, m: 12, d: 19 };
const ctx = { arrival: "2026-12-21T09:00", told: "2026-12-20T10:00", contact: "yes" as const, checkedIn: "yes" as const };
const cancel = (route: string, flight = "6E 1101") => `IndiGo: Flight ${flight} ${route} on 21 Dec, scheduled 02:10, is cancelled due to operational reasons.`;
const delay = (route: string) => `IndiGo: Flight 6E 1101 ${route} on 21 Dec, scheduled 02:10, is delayed by 7 hours due to technical reasons.`;

const form = (over: Partial<Parameters<typeof scopeOf>[0]> = {}) => ({ from: "Delhi", to: "Mumbai", domestic: "" as const, airline: "IndiGo", ...over });

describe("what covers a route and an airline", () => {
  it("a route inside India with an airline on the list is covered", () => {
    expect(scopeOf(form())).toEqual({ inScope: true, reasons: [], euUk: false });
    expect(scopeOf(form({ from: "DEL", to: "BLR", airline: "Air India Express" })).inScope).toBe(true);
  });

  it("a route with an end outside India is international, by code or by city", () => {
    for (const to of ["LHR", "London", "DXB", "Dubai", "FRA", "Frankfurt", "JFK"]) {
      const s = scopeOf(form({ to }));
      expect(s.inScope, to).toBe(false);
      expect(s.reasons, to).toEqual(["international"]);
    }
    expect(scopeOf(form({ from: "Singapore", to: "Delhi" })).inScope).toBe(false);
  });

  it("the passenger saying it is not a domestic flight is enough, even when the airports are not known", () => {
    expect(scopeOf(form({ from: "", to: "", domestic: "no" })).reasons).toEqual(["international"]);
    expect(scopeOf(form({ from: "Delhi", to: "Mumbai", domestic: "no" })).inScope).toBe(false);
  });

  it("an airline that is named and not on the list is not supported; an empty one is left to the engine", () => {
    expect(scopeOf(form({ airline: "British Airways" })).reasons).toEqual(["airline_not_supported"]);
    expect(scopeOf(form({ airline: "  indigo " })).inScope).toBe(true);
    expect(scopeOf(form({ airline: "" })).inScope).toBe(true);
    expect(scopeOf(form({ to: "LHR", airline: "Emirates" })).reasons).toEqual(["international", "airline_not_supported"]);
  });

  it("an airport Raasta does not know is not guessed at", () => {
    expect(scopeOf(form({ to: "Somewhere" })).inScope).toBe(true);
    expect(scopeOf(form({ from: "", to: "" })).inScope).toBe(true);
  });

  it("EU and UK routes are marked, others are not", () => {
    for (const to of ["LHR", "CDG", "Frankfurt", "Dublin", "Manchester"]) expect(scopeOf(form({ to })).euUk, to).toBe(true);
    for (const to of ["DXB", "JFK", "SIN", "Zurich", "Istanbul"]) expect(scopeOf(form({ to })).euUk, to).toBe(false);
    expect(scopeOf(form({ from: "Paris", to: "Delhi" })).euUk).toBe(true);
  });

  it("every airport in the data is either in India or counted as abroad, and the EU and UK ones are marked", () => {
    const airports = iata.airports as Record<string, { city: string; country: string }>;
    expect(Object.keys(airports).length).toBeGreaterThan(90);
    for (const [code, a] of Object.entries(airports)) {
      const s = scopeOf(form({ from: "DEL", to: code }));
      expect(s.inScope, code).toBe(a.country === "IN");
    }
  });
});

describe("no amount for a route the rules file does not cover", () => {
  it("DEL to LHR, cancelled: no decision, so no amount, pass or letter can be built", () => {
    const r = runMessage(cancel("DEL-LHR"), today, ctx);
    expect(r.decision.status).toBe("rejected");
    if (r.decision.status !== "rejected") return;
    expect(r.decision.missing).toEqual([]);
    expect(r.decision.invalid).toEqual([{ field: SCOPE_FIELD, reason: expect.any(String) }]);
    expect(JSON.stringify(r.decision)).not.toMatch(/inr|10000|amount/i);
  });

  it("a delay of over 6 hours abroad: no decision either", () => {
    expect(runMessage(delay("DEL-LHR"), today, ctx).decision.status).toBe("rejected");
  });

  it("an airline outside the list: no decision", () => {
    const parsed = parseMessage(cancel("DEL-BOM"), today);
    const { form: f } = formFromParsed(parsed);
    f.airline = "British Airways";
    f.arr = "2026-12-21T09:00";
    f.told = "2026-12-20T10:00";
    f.contact = "yes";
    expect(evaluate(f).decision.status).toBe("rejected");
  });

  it("the same message inside India still gets its decision", () => {
    const r = runMessage(cancel("DEL-BOM"), today, ctx);
    expect(r.decision.status).toBe("ok");
    expect(scopeOf(r.form).inScope).toBe(true);
  });

  it("no foreign airport and Indian origin ever yields a decision (every one in the data)", () => {
    const airports = iata.airports as Record<string, { country: string }>;
    for (const [code, a] of Object.entries(airports)) {
      if (a.country === "IN") continue;
      for (const route of [`DEL-${code}`, `${code}-DEL`]) {
        expect(runMessage(cancel(route), today, ctx).decision.status, route).toBe("rejected");
      }
    }
  });

  it("the scope refusal is not a field the passenger is asked to fill", () => {
    const r = runMessage(cancel("DEL-LHR"), today, ctx);
    const p = problems(r.decision, r.form);
    expect(p.missing.size).toBe(0);
    expect(p.invalid.size).toBe(0);
  });
});

describe("the wording", () => {
  const eng = en.scope;
  const hin = hi.scope;

  it("says what Raasta checks, in the words the owner gave", () => {
    expect(eng.notice).toBe("Raasta checks India’s DGCA rules only. Rules for flights to or from other countries can be different.");
    expect(hin.notice).toMatch(/^Raasta केवल भारत के DGCA नियमों की जाँच करता है।/);
    expect(hin.notice).toMatch(/अलग हो सकते हैं/);
  });

  it("has the same keys in both languages and none is empty", () => {
    expect(Object.keys(hin).sort()).toEqual(Object.keys(eng).sort());
    for (const v of [...Object.values(eng), ...Object.values(hin)]) expect(v.trim().length).toBeGreaterThan(0);
  });

  it("states no amount and no claim about what applies: no digit but the Regulation's number, no rupee, no clause", () => {
    for (const lang of [eng, hin]) {
      for (const [k, v] of Object.entries(lang)) {
        const text = v.replace("261/2004", "");
        expect(text, k).not.toMatch(/\d|₹|\bINR\b|\bRs\b|\bpara\b|\bCAR\b|पैरा/i);
      }
    }
    expect(eng.eu).not.toMatch(/entitle|owed|compensation|euro|€/i);
  });

  it("the link goes to the Regulation's own text on EUR-Lex", () => {
    expect(EUR_LEX_261).toBe("https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32004R0261");
    const src = readFileSync("web/src/ui/ScopeNotice.tsx", "utf8");
    expect(src).toMatch(/scope\.euUk && \(/);
    expect(src).toMatch(/href=\{EUR_LEX_261\} target="_blank" rel="noopener noreferrer"/);
  });
});

describe("where the notice is shown", () => {
  const result = readFileSync("web/src/screens/Result.tsx", "utf8");
  const confirm = readFileSync("web/src/screens/Confirm.tsx", "utf8");

  it("the result screen shows it before any pass, and never reaches the pass for such a flight", () => {
    const at = result.indexOf("if (!scope.inScope)");
    expect(at).toBeGreaterThan(0);
    expect(result.slice(at, at + 400)).toMatch(/<ScopeNotice page/);
    expect(result.indexOf("summarize(form, decision")).toBeGreaterThan(at);
    expect(result.indexOf('decision.status !== "ok") return <Navigate')).toBeGreaterThan(at);
  });

  it("the confirm screen shows it where the live answer would be, and lets the passenger on to read it", () => {
    expect(confirm).toMatch(/!scope\.inScope \? \(\s*<ScopeNotice/);
    expect(confirm).toMatch(/disabled=\{decision\.status !== "ok" && scope\.inScope\}/);
    // "What you are owed so far" is not shown above a notice that says no amount is shown.
    expect(confirm).toMatch(/className=\{scope\.inScope \? "confirm__live-title" : "visually-hidden"\}/);
  });
});
