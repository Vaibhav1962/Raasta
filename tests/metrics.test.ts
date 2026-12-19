// The two counters /decide writes: decisions by case and bad requests by kind. Every value is from a closed list
// written in the code, and nothing a person typed can reach a log line.

import { readFileSync } from "node:fs";
import * as fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { decide, defaultRules, type Facts } from "../rules";
import { decideResponse, handler } from "../backend/decide";
import { BAD_REQUEST_KINDS, caseOf, DECISION_CASES, emfLine, NAMESPACE, recordMetric, type MetricEvent } from "../backend/metrics";
import { passengerState, replayDays } from "../web/src/lib/replay";
import { runSample, sampleList } from "../web/src/lib/samples";

const post = (body: string) => ({ requestContext: { http: { method: "POST" } }, body, isBase64Encoded: false });
const outside = defaultRules.cause_phrases.outside_control[0]!.phrase;
// The shipped rules file lists no airline-caused phrases (cause_phrases.airline_caused is empty on purpose), so no
// message can be classed as the airline's own doing yet. caseOf must still be total if one is added, so the
// examples run on a copy of the rules with one added phrase. It changes none of the other classifications.
const airline = "crew shortage";
const rules = structuredClone(defaultRules);
rules.cause_phrases.airline_caused.push({ phrase: airline, clauses: [], basis: "test", mapping: "plain_language" });

const cancel = (over: Partial<Facts> = {}): Facts => ({
  event: "cancellation", airline: "IndiGo", flightNumber: "6E 1", scheduledDeparture: "2026-12-18T06:00:00+05:30", scheduledArrival: "2026-12-18T08:00:00+05:30",
  toldAt: "2026-12-18T01:00:00+05:30", contactGiven: true, ...over,
});
const delay = (over: Partial<Facts> = {}): Facts => ({
  event: "delay", airline: "IndiGo", flightNumber: "6E 1", scheduledDeparture: "2026-12-18T06:00:00+05:30", scheduledArrival: "2026-12-18T08:00:00+05:30",
  delayedDeparture: "2026-12-18T11:00:00+05:30", checkedInOnTime: true, domestic: true, ...over,
});
const denied = (over: Partial<Facts> = {}): Facts => ({
  event: "denied_boarding", airline: "IndiGo", flightNumber: "6E 1", scheduledDeparture: "2026-12-18T06:00:00+05:30", alternateDeparture: null, deniedDueToOverbooking: true, ...over,
});

const EXAMPLES: [string, Facts, (typeof DECISION_CASES)[number]][] = [
  ["told three days ahead", cancel({ toldAt: "2026-12-15T06:00:00+05:30" }), "cancel_informed"],
  ["late, the airline's own cause", cancel({ reason: airline }), "cancel_cash_owed"],
  ["late, no reason given", cancel(), "cancel_cash_conditional"],
  ["late, outside its control", cancel({ reason: outside }), "cancel_no_cash_outside_control"],
  ["late, no contact details given", cancel({ contactGiven: false, reason: airline }), "cancel_no_cash_no_contact"],
  ["delay of five hours", delay({ reason: airline }), "delay_open"],
  ["delay of half an hour", delay({ delayedDeparture: "2026-12-18T06:30:00+05:30" }), "delay_not_yet"],
  ["delay outside its control", delay({ reason: outside }), "delay_excused"],
  ["denied, no alternate", denied(), "denied_cash"],
  ["denied, alternate within the hour", denied({ alternateDeparture: "2026-12-18T06:30:00+05:30" }), "denied_no_liability"],
  ["denied, not oversold", denied({ deniedDueToOverbooking: false }), "denied_not_overbooked"],
  ["missing facts", { event: "delay", airline: "IndiGo", flightNumber: "6E 1" } as Facts, "rejected"],
];

describe("caseOf", () => {
  for (const [name, facts, want] of EXAMPLES) {
    it(`${name} is ${want}`, () => expect(caseOf(decide(facts, rules))).toBe(want));
  }

  it("the examples reach every value on the list, and the list has no repeats", () => {
    expect(new Set(EXAMPLES.map((e) => e[2]))).toEqual(new Set(DECISION_CASES));
    expect(new Set(DECISION_CASES).size).toBe(DECISION_CASES.length);
  });

  it("every sample and every replay passenger gets a value from the list", () => {
    const today = { y: 2026, m: 12, d: 17 };
    const all = [
      ...sampleList().map((s) => runSample(s, today).decision),
      ...replayDays().flatMap((day) => day.passengers.map((p) => passengerState(day, p).decision)),
    ];
    expect(all.length).toBeGreaterThan(5);
    for (const d of all) expect(DECISION_CASES).toContain(caseOf(d));
  });

  it("for randomized facts, always a value from the list and never a throw", () => {
    const when = fc.integer({ min: 0, max: 72 * 60 }).map((m) => new Date(Date.UTC(2026, 11, 18, 0, 30) + m * 60_000).toISOString().replace(/\.\d+Z$/, "+00:00"));
    const text = fc.oneof(fc.constantFrom(outside, airline, "", "unknown", "crew", "fog"), fc.string({ maxLength: 40 }));
    const facts = fc.record(
      {
        event: fc.constantFrom("cancellation", "delay", "denied_boarding", "other"),
        airline: fc.constantFrom("IndiGo", "", "Air India"),
        flightNumber: fc.constantFrom("6E 1", ""),
        scheduledDeparture: when,
        scheduledArrival: when,
        toldAt: when,
        delayedDeparture: when,
        alternateDeparture: fc.option(when),
        reason: fc.option(text),
        contactGiven: fc.boolean(),
        checkedInOnTime: fc.boolean(),
        domestic: fc.boolean(),
        deniedDueToOverbooking: fc.boolean(),
        baseFarePlusFuelInr: fc.option(fc.integer({ min: -5, max: 30000 })),
      },
      { requiredKeys: [] },
    );
    fc.assert(fc.property(facts, (f) => DECISION_CASES.includes(caseOf(decide(f as Facts, rules)))), { numRuns: 1500, seed: 20261219 });
  });
});

describe("the counter line", () => {
  afterEach(() => vi.restoreAllMocks());

  it("is Embedded Metric Format with one dimension and one count, and nothing else", () => {
    const line = JSON.parse(emfLine({ name: "Decisions", dimension: "Case", value: "delay_open" }, new Date(1_800_000_000_000))!);
    expect(line).toEqual({
      _aws: { Timestamp: 1_800_000_000_000, CloudWatchMetrics: [{ Namespace: NAMESPACE, Dimensions: [["Case"]], Metrics: [{ Name: "Decisions", Unit: "Count" }] }] },
      Case: "delay_open",
      Decisions: 1,
    });
    const bad = JSON.parse(emfLine({ name: "BadRequests", dimension: "Kind", value: "bad_json" })!);
    expect(Object.keys(bad).sort()).toEqual(["BadRequests", "Kind", "_aws"]);
  });

  it("refuses a value that is not on the list", () => {
    expect(emfLine({ name: "Decisions", dimension: "Case", value: "6E 1234" } as unknown as MetricEvent)).toBeNull();
    expect(emfLine({ name: "BadRequests", dimension: "Kind", value: "delay_open" } as unknown as MetricEvent)).toBeNull();
    expect(emfLine({ name: "Other", dimension: "Case", value: "rejected" } as unknown as MetricEvent)).toBeNull();
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    recordMetric({ name: "Decisions", dimension: "Case", value: "free text" } as unknown as MetricEvent);
    expect(log).not.toHaveBeenCalled();
  });

  it("one line per request through the handler; none of what was typed is in it", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const typed = fc.record({
      reason: fc.stringMatching(/^[A-Za-z0-9 ]{8,60}$/),
      flight: fc.stringMatching(/^[A-Z]{2} ?[0-9]{3,4}$/),
      air: fc.stringMatching(/^[A-Za-z ]{8,30}$/),
    });
    await fc.assert(
      fc.asyncProperty(typed, fc.constantFrom("cancellation", "delay", "denied_boarding"), async (t, event) => {
        log.mockClear();
        const base = event === "cancellation" ? cancel() : event === "delay" ? delay() : denied();
        const facts = { ...base, reason: t.reason, flightNumber: t.flight, airline: t.air, baseFarePlusFuelInr: 4321 };
        const res = await handler(post(JSON.stringify(facts)));
        expect(res.statusCode).toBe(200);
        expect(log).toHaveBeenCalledTimes(1);
        const line = String(log.mock.calls[0]![0]);
        const parsed = JSON.parse(line);
        expect(Object.keys(parsed).sort()).toEqual(["Case", "Decisions", "_aws"]);
        expect(DECISION_CASES).toContain(parsed.Case);
        for (const s of [t.reason, t.flight, t.air, "4321", "2026-12-18", "IndiGo", "6E"]) expect(line, s).not.toContain(s.trim());
      }),
      { numRuns: 60, seed: 20261219 },
    );
  });

  it("the Rejection case is counted too, and a method other than POST counts nothing", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    await handler(post(JSON.stringify({ event: "delay", airline: "x", flightNumber: "y" })));
    expect(JSON.parse(String(log.mock.calls[0]![0])).Case).toBe("rejected");
    log.mockClear();
    expect((await handler({ requestContext: { http: { method: "GET" } } })).statusCode).toBe(405);
    expect(log).not.toHaveBeenCalled();
  });

  it("decideResponse without a counter writes nothing", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    decideResponse(JSON.stringify(cancel()));
    expect(log).not.toHaveBeenCalled();
  });
});

describe("bad requests are counted by kind", () => {
  const f = cancel();
  const CASES: [string, string, (typeof BAD_REQUEST_KINDS)[number]][] = [
    ["not JSON", "not json", "bad_json"],
    ["empty body", "", "bad_json"],
    ["a body over the limit", JSON.stringify({ reason: "x".repeat(5000) }), "too_big"],
    ["Hindi text over the limit in bytes", JSON.stringify({ reason: "क".repeat(1400) }), "too_big"],
    ["a field the engine does not read", JSON.stringify({ ...f, name: "A. Passenger" }), "unknown_field"],
    ["__proto__", '{"__proto__":{"event":"delay"},"event":"delay","airline":"x","flightNumber":"y"}', "unknown_field"],
    ["a number where text goes", JSON.stringify({ ...f, reason: 5 }), "wrong_type"],
    ["text where a yes/no goes", JSON.stringify({ ...f, contactGiven: "yes" }), "wrong_type"],
    ["an array", "[]", "wrong_type"],
    ["null", "null", "wrong_type"],
    ["a number", "12", "wrong_type"],
    ["a number that is not finite", '{"event":"delay","airline":"x","flightNumber":"y","baseFarePlusFuelInr":1e999}', "wrong_type"],
    ["a reason over 500 characters", JSON.stringify({ ...f, reason: "x".repeat(501) }), "too_long"],
    ["no event", JSON.stringify({ airline: "x", flightNumber: "y" }), "missing_required"],
    ["no flight number", JSON.stringify({ event: "delay", airline: "IndiGo" }), "missing_required"],
  ];

  for (const [name, raw, kind] of CASES) {
    it(`${name}: ${kind}`, () => {
      const seen: MetricEvent[] = [];
      const res = decideResponse(raw, (m) => seen.push(m));
      expect(res.statusCode).toBeGreaterThanOrEqual(400);
      expect(seen).toEqual([{ name: "BadRequests", dimension: "Kind", value: kind }]);
    });
  }

  it("every kind on the list is produced by some request, and every refusal in the code names a kind on the list", () => {
    const seen = new Set<string>();
    for (const [, raw] of CASES) decideResponse(raw, (m) => seen.add(m.value));
    expect(seen).toEqual(new Set(BAD_REQUEST_KINDS));
    const src = readFileSync("backend/decide.ts", "utf8");
    const used = [...src.matchAll(/\b(?:bad|refuse)\((?:\d+, )?"(\w+)"/g)].map((m) => m[1]!);
    expect(used.length).toBeGreaterThanOrEqual(8);
    for (const k of used) expect(BAD_REQUEST_KINDS, k).toContain(k);
    // no bad request returns without a count: the only literal 4xx answer is the wrong method
    expect([...src.matchAll(/json\((4\d\d)/g)].map((m) => m[1])).toEqual(["405"]); // the method check is the one refusal that is not a bad request
  });

  it("a body that is not JSON gives one line with only the kind", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    await handler(post("{{{ my name is Asha and my flight is 6E 1234"));
    expect(log).toHaveBeenCalledTimes(1);
    const line = String(log.mock.calls[0]![0]);
    expect(Object.keys(JSON.parse(line)).sort()).toEqual(["BadRequests", "Kind", "_aws"]);
    expect(line).not.toMatch(/Asha|6E 1234/);
    log.mockRestore();
  });
});

describe("the dashboard", () => {
  const src = readFileSync("infra/lib/dashboard.ts", "utf8");
  const list = (name: string) => [...src.slice(src.indexOf(`export const ${name}`)).split("];")[0]!.matchAll(/"(\w+)"/g)].map((m) => m[1]);

  it("charts exactly the cases and kinds the code counts, in the code's namespace", () => {
    expect(list("CASES")).toEqual([...DECISION_CASES]);
    expect(list("KINDS")).toEqual([...BAD_REQUEST_KINDS]);
    expect(src).toContain(`NAMESPACE = "${NAMESPACE}"`);
    expect(src).toContain('DASHBOARD_NAME = "Praapya"');
  });

  it("is one dashboard, and the function gets no new permission for the counters", () => {
    const stack = readFileSync("infra/lib/backend-stack.ts", "utf8");
    expect(stack.match(/addDashboard\(this/g)).toHaveLength(1);
    expect(stack).not.toMatch(/cloudwatch:PutMetricData/);
    expect(stack).toMatch(/const decide = nodeFunction\(this, "Decide", "decide\.ts"\);/); // still no policy statement on Decide
    expect(stack).not.toMatch(/decide\.addToRolePolicy/);
  });
});
