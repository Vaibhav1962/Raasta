import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compareExpected, renderLog, runFieldCase, scrubProblems, summarise, validateMessages, type FieldMessage } from "../web/src/lib/fieldtest";
import { evaluate, formFromParsed } from "../web/src/lib/form";
import { parseMessage } from "../web/src/lib/parseMessage";

// Throwaway fixtures for the harness itself. They are not the field-test messages.
const SAMPLE =
  "Dear Customer, due to operational reasons your flight 6E 2134 DEL–BLR on 18 Dec, scheduled 06:00, stands cancelled. Please visit goindigo.in to rebook or request a refund.";

const good: FieldMessage = {
  id: "t1",
  airline: "IndiGo",
  received_on: "2026-12-18",
  message: SAMPLE,
  context: { arrival: "2026-12-18T08:50", told: "2026-12-18T02:40", contact: "yes" },
  truth: { event: "cancellation", flightNumber: "6E 2134", date: "2026-12-18", time: "06:00", reason: "operational reasons", from: "DEL", to: "BLR" },
  expected: { refund: "owed", cash: { status: "conditional", inr: 10000, upTo: true } },
  reviewed_for_privacy: true,
};

describe("running one message", () => {
  it("a message the parser reads completely needs no help and the engine agrees", () => {
    const r = runFieldCase(good);
    expect(r.parser).toEqual({ airline: "ok", event: "ok", flightNumber: "ok", date: "ok", time: "ok", reason: "ok", route: "ok" });
    expect(r.corrections).toEqual([]);
    expect(r).toMatchObject({ engine: "match", mismatches: [], letterOk: true, cardOk: true });
  });

  it("a field the parser misses is counted as missing and fixed by hand, and the engine still gets the right facts", () => {
    const r = runFieldCase({ ...good, message: "IndiGo: flight 6E 2134 on 18 Dec is cancelled. We apologise." });
    expect(r.parser.time).toBe("missing");
    expect(r.parser.reason).toBe("missing");
    expect(r.parser.route).toBe("missing");
    expect(r.corrections).toEqual(expect.arrayContaining(["time", "reason", "route"]));
    expect(r.engine).toBe("match");
  });

  it("a reason the parser makes up when the message gives none is marked invented", () => {
    const m = { ...good, message: "Flight 6E 2134 DEL–BLR on 18 Dec, scheduled 06:00, stands cancelled due to the above.", truth: { ...good.truth, reason: null } };
    const r = runFieldCase(m);
    expect(r.parser.reason).toBe("invented");
    expect(r.corrections).toContain("reason");
  });

  it("a wrong value is marked wrong, not missing", () => {
    const r = runFieldCase({ ...good, truth: { ...good.truth, flightNumber: "6E 2135" } });
    expect(r.parser.flightNumber).toBe("wrong");
  });

  it("an engine answer that differs from the person's is reported with the difference", () => {
    const r = runFieldCase({ ...good, expected: { refund: "owed", cash: { status: "owed", inr: 10000, upTo: true } } });
    expect(r.engine).toBe("mismatch");
    expect(r.mismatches).toEqual(["cash: expected owed, got conditional"]);
  });

  it("a wrong amount is reported too", () => {
    const r = runFieldCase({ ...good, expected: { cash: { status: "conditional", inr: 7500, upTo: true } } });
    expect(r.mismatches).toEqual(["cash amount: expected 7500, got 10000"]);
  });

  it("facts the engine cannot accept are reported as rejected with the missing fields", () => {
    const r = runFieldCase({ ...good, context: { told: "2026-12-18T02:40", contact: "yes" } });
    expect(r.engine).toBe("rejected");
    expect(r.rejection).toEqual(["scheduledArrival"]);
    expect(r.letterOk).toBeNull();
  });

  it("a delay and a denied boarding run through too", () => {
    const delay = runFieldCase({
      id: "t-delay",
      airline: "Air India",
      received_on: "2026-12-18",
      message: "Air India: Flight AI 101 DEL–BOM scheduled to depart at 06:00 on 18 Dec is delayed by 2 hours 15 minutes due to technical snag.",
      context: { arrival: "2026-12-18T08:10", checkedIn: "yes" },
      truth: { event: "delay", flightNumber: "AI 101", date: "2026-12-18", time: "06:00", reason: "technical snag", from: "DEL", to: "BOM" },
      expected: { meals: "conditional", hotel: "not_yet" },
      reviewed_for_privacy: true,
    });
    expect(delay).toMatchObject({ engine: "match", corrections: [] });
    const denied = runFieldCase({
      id: "t-denied",
      airline: "IndiGo",
      received_on: "2026-12-18",
      message: "We regret that you were denied boarding on flight 6E 301 on 18 Dec scheduled 06:00 as the flight was overbooked.",
      context: { alternate: "2026-12-18T15:00", oversold: "yes" },
      truth: { event: "denied_boarding", flightNumber: "6E 301", date: "2026-12-18", time: "06:00", reason: null },
      expected: { cash: { status: "owed", inr: 10000, upTo: true } },
      reviewed_for_privacy: true,
    });
    expect(denied.engine).toBe("match");
  });

  it("compareExpected says what differs for every kind", () => {
    const { decision } = evaluate(formFromParsed(parseMessage(SAMPLE, { y: 2026, m: 12, d: 17 })).form);
    expect(compareExpected(decision, {})).toEqual(["the engine rejected the facts"]);
  });
});

describe("the summary and the log", () => {
  const results = [runFieldCase(good), runFieldCase({ ...good, id: "t2", message: "IndiGo: flight 6E 2134 on 18 Dec is cancelled." }), runFieldCase({ ...good, id: "t3", expected: { cash: { status: "owed" } } })];

  it("counts what was read right, by field, and what needed help", () => {
    const s = summarise(results);
    expect(s.total).toBe(3);
    expect(s.byAirline).toEqual({ IndiGo: 3 });
    expect(s.readWithoutHelp).toBe(2);
    expect(s.field.event).toEqual({ ok: 3, of: 3 });
    expect(s.field.time).toEqual({ ok: 2, of: 3 });
    expect(s.engineMatch).toBe(2);
    expect(s.engineMismatch).toBe(1);
    expect(s.letterOk).toBe(3);
  });

  it("the log shows the numbers, says no model read the messages, and lists what went wrong", () => {
    const log = renderLog(results);
    expect(log).toContain("pattern parser, `MODEL_PROVIDER=none`. No model was involved.");
    expect(log).toContain("Read completely with no help from the passenger: 2 of 3 (67%)");
    expect(log).toContain("| time | 2 | 3 | 67% |");
    expect(log).toContain("## What it got wrong");
    expect(log).toContain("**t3**");
    expect(log).toContain("cash: expected owed, got conditional");
  });

  it("an empty run says so instead of printing zeros", () => {
    expect(renderLog([])).toContain("No messages yet.");
    expect(renderLog([])).not.toContain("## Numbers");
  });
});

describe("the privacy screen, because this repository is public", () => {
  it("flags phone numbers, emails, PNRs and named greetings", () => {
    expect(scrubProblems("call 9876543210 now")).toEqual(["9876543210"]);
    expect(scrubProblems("call +91 98765 43210")).toEqual(["+91 98765 43210"]);
    expect(scrubProblems("call 98765-43210")).toEqual(["98765-43210"]);
    expect(scrubProblems("call 09876543210 or 919876543210")).toHaveLength(2);
    expect(scrubProblems("mail priya.s@gmail.com")).toEqual(["priya.s@gmail.com"]);
    expect(scrubProblems("your PNR X7K9QZ is cancelled")).toEqual(["X7K9QZ"]);
    expect(scrubProblems("Dear Priya, your flight")).toEqual(["Dear Priya"]);
    expect(scrubProblems("Dear Mr. Sharma")).toContain("Mr. Sharma");
  });

  it("does not flag the book's sample, a flight number written without a space, or generic greetings", () => {
    expect(scrubProblems(SAMPLE)).toEqual([]);
    expect(scrubProblems("flight 6E 2134 scheduled 06:00, arrives 08:50, fare 12000, order 10000")).toEqual([]);
    expect(scrubProblems("flight 6E2134 on 18 Dec")).toEqual([]);
    expect(scrubProblems("Dear Customer, Dear Passenger, Dear Sir")).toEqual([]);
  });

  it("a message with personal data does not validate until it is cleaned or cleared", () => {
    const dirty = { ...good, message: `${SAMPLE} PNR X7K9QZ` };
    expect(validateMessages([dirty])).toEqual(['t1: looks like personal data: "X7K9QZ" (remove it, or list it in scrub_ignore after checking)']);
    expect(validateMessages([{ ...dirty, scrub_ignore: ["X7K9QZ"] }])).toEqual([]);
  });

  it("every message must be marked as reviewed for privacy", () => {
    expect(validateMessages([{ ...good, reviewed_for_privacy: false }])[0]).toContain("reviewed_for_privacy must be true");
  });
});

describe("message format", () => {
  it("accepts a complete message and rejects missing pieces", () => {
    expect(validateMessages([good])).toEqual([]);
    expect(validateMessages([good, good])).toContain("t1: duplicate id");
    expect(validateMessages([{ ...good, expected: {} }])).toContain("t1: expected must say what the passenger should be told");
    expect(validateMessages([{ ...good, context: { arrival: "18 Dec 8:50" } }])).toContain("t1: context.arrival must be YYYY-MM-DDTHH:MM");
    const noReason = { ...good, truth: { event: "cancellation", flightNumber: "6E 1", date: "2026-12-18", time: "06:00" } } as unknown as FieldMessage;
    expect(validateMessages([noReason])).toContain("t1: truth.reason must be given, as null when the message gives none");
  });

  it("the real messages file is valid (and may be empty until the owner adds messages)", () => {
    const file = JSON.parse(readFileSync(new URL("../fieldtest/messages.json", import.meta.url), "utf8")) as { messages: FieldMessage[] };
    expect(validateMessages(file.messages)).toEqual([]);
  });
});
