import { describe, expect, it } from "vitest";
import { addMinutesLocal, emptyForm, evaluate, formFromParsed, formToFacts, problems, type Form } from "../web/src/lib/form";
import { parseMessage } from "../web/src/lib/parseMessage";

const today = { y: 2026, m: 12, d: 17 };
const SAMPLE =
  "Dear Customer, due to operational reasons your flight 6E 2134 DEL–BLR on 18 Dec, scheduled 06:00, stands cancelled. Please visit goindigo.in to rebook or request a refund.";

describe("form from a parsed message", () => {
  it("prefills what the message holds and tags it as from the message", () => {
    const { form, sources } = formFromParsed(parseMessage(SAMPLE, today));
    expect(form).toMatchObject({
      event: "cancellation",
      airline: "IndiGo",
      flightNumber: "6E 2134",
      from: "Delhi",
      to: "Bengaluru",
      dep: "2026-12-18T06:00",
      reason: "operational reasons",
      domestic: "yes",
    });
    expect(sources).toMatchObject({ event: "message", dep: "message", reason: "message", domestic: "message" });
  });

  it("leaves arrival, time told and the contact answer for the passenger", () => {
    const { form, sources } = formFromParsed(parseMessage(SAMPLE, today));
    expect(form.arr).toBe("");
    expect(form.told).toBe("");
    expect(form.contact).toBe("");
    expect(sources.arr).toBeUndefined();
  });

  it("works out the new departure from a stated delay, and from a revised time", () => {
    const a = formFromParsed(parseMessage("Flight AI 101 scheduled 06:00 on 18 Dec is delayed by 2 hours 15 minutes.", today));
    expect(a.form.delayed).toBe("2026-12-18T08:15");
    const b = formFromParsed(parseMessage("Flight 6E 2134 on 18 Dec scheduled 23:30 is rescheduled. New departure time is 01:10.", today));
    expect(b.form.delayed).toBe("2026-12-19T01:10");
  });

  it("does not guess domestic when a code is unknown", () => {
    expect(formFromParsed(parseMessage("Flight 6E 2134 XXX-BLR on 18 Dec is cancelled", today)).form.domestic).toBe("");
  });
});

describe("form to facts", () => {
  const base: Form = { ...emptyForm, event: "cancellation", airline: "IndiGo", flightNumber: "6E 2134", dep: "2026-12-18T06:00", arr: "2026-12-18T08:50", told: "2026-12-18T02:40", contact: "yes", reason: "operational reasons" };

  it("adds the IST offset to every time", () => {
    const f = formToFacts(base);
    expect(f.scheduledDeparture).toBe("2026-12-18T06:00:00+05:30");
    expect(f.toldAt).toBe("2026-12-18T02:40:00+05:30");
    expect(f.contactGiven).toBe(true);
  });

  it("leaves an unanswered question undefined rather than false", () => {
    const f = formToFacts({ ...base, contact: "" });
    expect("contactGiven" in f).toBe(false);
  });

  it("a blank reason is null, a blank fare is omitted, a bad fare is NaN for the engine to refuse", () => {
    expect(formToFacts({ ...base, reason: "  " }).reason).toBeNull();
    expect("baseFarePlusFuelInr" in formToFacts(base)).toBe(false);
    expect(formToFacts({ ...base, fare: "₹6,850" }).baseFarePlusFuelInr).toBe(6850);
    expect(Number.isNaN(formToFacts({ ...base, fare: "abc" }).baseFarePlusFuelInr)).toBe(true);
  });

  it("only sends the fields of the chosen event", () => {
    const f = formToFacts({ ...base, delayed: "2026-12-18T08:00", checkedIn: "yes", oversold: "yes" });
    expect("delayedDeparture" in f).toBe(false);
    expect("checkedInOnTime" in f).toBe(false);
    expect("deniedDueToOverbooking" in f).toBe(false);
  });

  it("delay: checked in and domestic answers", () => {
    const f = formToFacts({ ...base, event: "delay", delayed: "2026-12-18T08:15", checkedIn: "yes", domestic: "no" });
    expect(f).toMatchObject({ delayedDeparture: "2026-12-18T08:15:00+05:30", checkedInOnTime: true, domestic: false });
  });

  it("denied boarding: no alternate is null, an alternate needs its time, not sure leaves oversold open", () => {
    const d: Form = { ...emptyForm, event: "denied_boarding", airline: "IndiGo", flightNumber: "6E 301", dep: "2026-12-18T06:00" };
    expect(formToFacts({ ...d, alt: "none" }).alternateDeparture).toBeNull();
    expect("alternateDeparture" in formToFacts({ ...d, alt: "taken" })).toBe(false);
    expect(formToFacts({ ...d, alt: "taken", altAt: "2026-12-18T15:00" }).alternateDeparture).toBe("2026-12-18T15:00:00+05:30");
    expect("deniedDueToOverbooking" in formToFacts({ ...d, oversold: "unsure" })).toBe(false);
    expect(formToFacts({ ...d, oversold: "no" }).deniedDueToOverbooking).toBe(false);
  });
});

describe("what the engine says is missing", () => {
  it("the sample message alone is missing arrival, time told and the contact answer", () => {
    const { form } = formFromParsed(parseMessage(SAMPLE, today));
    const { decision } = evaluate(form);
    expect(decision.status).toBe("rejected");
    const p = problems(decision, form);
    expect([...p.missing].sort()).toEqual(["arr", "contact", "told"]);
  });

  it("once those are added the engine gives the book's result, with the cash conditional", () => {
    const { form } = formFromParsed(parseMessage(SAMPLE, today));
    const done: Form = { ...form, arr: "2026-12-18T08:50", told: "2026-12-18T02:40", contact: "yes" };
    const { decision } = evaluate(done);
    expect(decision.status).toBe("ok");
    if (decision.status === "ok") {
      expect(decision.derived).toMatchObject({ noticeMinutes: 200, blockMinutes: 170 });
      const cash = decision.entitlements.find((e) => e.kind === "cash_compensation")!;
      expect(cash).toMatchObject({ status: "conditional", amount: { inr: 10000, upTo: true } });
    }
  });

  it("a delay over six hours asks whether the flight is domestic; denied boarding asks about the alternate", () => {
    const delay: Form = { ...emptyForm, event: "delay", airline: "IndiGo", flightNumber: "6E 1", dep: "2026-12-18T06:00", arr: "2026-12-18T08:00", delayed: "2026-12-18T14:00" };
    expect([...problems(evaluate(delay).decision, delay).missing]).toEqual(["domestic"]);
    const denied: Form = { ...emptyForm, event: "denied_boarding", airline: "IndiGo", flightNumber: "6E 1", dep: "2026-12-18T06:00" };
    expect([...problems(evaluate(denied).decision, denied).missing]).toEqual(["alt"]);
    const taken: Form = { ...denied, alt: "taken" };
    expect([...problems(evaluate(taken).decision, taken).missing]).toEqual(["altAt"]);
  });

  it("an arrival before the departure is invalid, on the arrival field", () => {
    const f: Form = { ...emptyForm, event: "cancellation", airline: "IndiGo", flightNumber: "6E 1", dep: "2026-12-18T06:00", arr: "2026-12-18T05:00", told: "2026-12-18T02:00", contact: "yes" };
    const p = problems(evaluate(f).decision, f);
    expect(p.invalid.get("arr")).toBe("scheduledArrival");
  });

  it("addMinutesLocal crosses midnight and month ends", () => {
    expect(addMinutesLocal("2026-12-31T23:30", 90)).toBe("2027-01-01T01:00");
    expect(addMinutesLocal("nope", 5)).toBe("");
  });
});
