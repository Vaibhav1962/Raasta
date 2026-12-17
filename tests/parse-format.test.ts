import { describe, expect, it } from "vitest";
import { parseMessage, type Today } from "../web/src/lib/parseMessage";
import { fill, fmtDate, fmtDateTime, fmtDuration, fmtLongDate, fmtRs, fmtRupees, fmtTime, isoToLocal, localToIso } from "../web/src/lib/format";
import { isDomesticRoute } from "../web/src/lib/iata";

const today: Today = { y: 2026, m: 12, d: 17 };
const parse = (t: string) => parseMessage(t, today);
const at = (t: string, s: { start: number; end: number }) => t.slice(s.start, s.end);

const SAMPLE =
  "Dear Customer, due to operational reasons your flight 6E 2134 DEL–BLR on 18 Dec, scheduled 06:00, stands cancelled. Please visit goindigo.in to rebook or request a refund.";

describe("pattern parser: the book's sample message", () => {
  const p = parse(SAMPLE);

  it("reads every field the message holds", () => {
    expect(p.looksLikeFlightMessage).toBe(true);
    expect(p.event?.value).toBe("cancellation");
    expect(p.airline?.value).toBe("IndiGo");
    expect(p.flightNumber?.value).toBe("6E 2134");
    expect(p.from?.value).toBe("DEL");
    expect(p.to?.value).toBe("BLR");
    expect(p.date?.value).toEqual({ y: 2026, m: 12, d: 18, yearAssumed: true });
    expect(p.time?.value).toBe("06:00");
    expect(p.reason?.value).toBe("operational reasons");
  });

  it("points every value back at the words it came from", () => {
    expect(at(SAMPLE, p.flightNumber!.span)).toBe("6E 2134");
    expect(at(SAMPLE, p.from!.span)).toBe("DEL");
    expect(at(SAMPLE, p.to!.span)).toBe("BLR");
    expect(at(SAMPLE, p.date!.span)).toBe("18 Dec");
    expect(at(SAMPLE, p.time!.span)).toBe("06:00");
    expect(at(SAMPLE, p.reason!.span)).toBe("operational reasons");
    expect(at(SAMPLE, p.event!.span).toLowerCase()).toBe("cancelled");
  });

  it("leaves out what the SMS does not say: arrival and when it was received", () => {
    expect(p.newTime).toBeUndefined();
    expect(p.delayMinutes).toBeUndefined();
  });
});

describe("pattern parser: other messages", () => {
  it("a fog cancellation with an explicit year", () => {
    const t = "IndiGo: Flight 6E 6115 BOM-DEL on 31 Dec 2025 is cancelled due to dense fog at Delhi. We regret the inconvenience.";
    const p = parse(t);
    expect(p.event?.value).toBe("cancellation");
    expect(p.date?.value).toEqual({ y: 2025, m: 12, d: 31, yearAssumed: false });
    expect(p.reason?.value).toBe("dense fog at Delhi");
    expect(p.from?.value).toBe("BOM");
  });

  it("a delay with a stated length and a reason", () => {
    const t = "Air India: Flight AI 101 scheduled to depart at 06:00 on 18 Dec is delayed by 2 hours 15 minutes due to technical snag.";
    const p = parse(t);
    expect(p.event?.value).toBe("delay");
    expect(p.airline?.value).toBe("Air India");
    expect(p.flightNumber?.value).toBe("AI 101");
    expect(p.time?.value).toBe("06:00");
    expect(p.delayMinutes?.value).toBe(135);
    expect(p.reason?.value).toBe("technical snag");
  });

  it("a revised departure time is kept apart from the scheduled one", () => {
    const p = parse("Your flight 6E 2134 on 18 Dec, scheduled 06:00, has been rescheduled. New departure time is 08:30.");
    expect(p.event?.value).toBe("delay");
    expect(p.time?.value).toBe("06:00");
    expect(p.newTime?.value).toBe("08:30");
  });

  it("denied boarding", () => {
    const p = parse("We regret that you were denied boarding on flight 6E 301 as the flight was overbooked.");
    expect(p.event?.value).toBe("denied_boarding");
    expect(p.flightNumber?.value).toBe("6E 301");
  });

  it("an airline named in words, with no flight code", () => {
    const p = parse("SpiceJet regrets that your flight tomorrow has been cancelled.");
    expect(p.airline?.value).toBe("SpiceJet");
    expect(p.looksLikeFlightMessage).toBe(true);
  });

  it("not a flight message", () => {
    expect(parse("Hi, my meeting got cancelled, see you tomorrow").looksLikeFlightMessage).toBe(false);
    expect(parse("Your OTP is 482913").looksLikeFlightMessage).toBe(false);
    expect(parse("").looksLikeFlightMessage).toBe(false);
  });

  it("12-hour and 4-digit times", () => {
    expect(parse("flight 6E 2134 scheduled 6:05 PM is cancelled").time?.value).toBe("18:05");
    expect(parse("flight 6E 2134 cancelled, departure 0600 hrs").time?.value).toBe("06:00");
  });

  it("a dotted date is not read as a time", () => {
    const p = parse("flight 6E 2134 on 18.12.2026 at 06:00 is cancelled");
    expect(p.date?.value).toEqual({ y: 2026, m: 12, d: 18, yearAssumed: false });
    expect(p.time?.value).toBe("06:00");
  });

  it("date formats and the year when the message has none", () => {
    expect(parse("flight 6E 2134 cancelled on 18/12/2026").date?.value).toMatchObject({ y: 2026, m: 12, d: 18 });
    expect(parse("flight 6E 2134 cancelled on December 18").date?.value).toMatchObject({ m: 12, d: 18 });
    expect(parse("flight 6E 2134 cancelled on 18th December").date?.value).toMatchObject({ m: 12, d: 18 });
    // 3 Jan is long past in this year, so it means next January.
    expect(parse("flight 6E 2134 cancelled on 3 Jan").date?.value).toEqual({ y: 2027, m: 1, d: 3, yearAssumed: true });
    expect(parse("flight 6E 2134 cancelled on 31 Feb").date).toBeUndefined();
  });

  it("a reason the message never gives is left out, not guessed", () => {
    expect(parse("Your flight 6E 2134 on 18 Dec stands cancelled.").reason).toBeUndefined();
  });
});

describe("domestic route from the airport codes", () => {
  it("is known only when both codes are", () => {
    expect(isDomesticRoute("DEL", "BLR")).toBe(true);
    expect(isDomesticRoute("DEL", "DXB")).toBe(false);
    expect(isDomesticRoute("DEL", "XXX")).toBeUndefined();
  });
});

describe("formatting", () => {
  it("dates and times read the wall clock as written", () => {
    expect(fmtTime("2026-12-18T06:00:00+05:30")).toBe("06:00");
    expect(fmtDate("2026-12-18T06:00:00+05:30", "en")).toBe("Fri 18 Dec");
    expect(fmtDateTime("2026-12-18T06:00:00+05:30", "en")).toBe("Fri 18 Dec, 06:00");
    expect(fmtLongDate("2026-12-18T06:00:00+05:30")).toBe("18 December 2026");
    expect(fmtDate("2026-12-18T06:00", "hi")).toMatch(/18/);
  });

  it("converts between a datetime-local value and an ISO string with the IST offset", () => {
    expect(localToIso("2026-12-18T06:00")).toBe("2026-12-18T06:00:00+05:30");
    expect(isoToLocal("2026-12-18T06:00:00+05:30")).toBe("2026-12-18T06:00");
    expect(localToIso("")).toBeUndefined();
    expect(localToIso("2026-12-18")).toBeUndefined();
  });

  it("durations in English and Hindi", () => {
    expect(fmtDuration(200, "en")).toBe("3 hours 20 minutes");
    expect(fmtDuration(60, "en")).toBe("1 hour");
    expect(fmtDuration(45, "en")).toBe("45 minutes");
    expect(fmtDuration(1, "en")).toBe("1 minute");
    expect(fmtDuration(200, "hi")).toBe("3 घंटे 20 मिनट");
    expect(fmtDuration(60, "hi")).toBe("1 घंटा");
    expect(fmtDuration(45, "hi")).toBe("45 मिनट");
  });

  it("rupees use Indian grouping", () => {
    expect(fmtRupees(10000)).toBe("₹10,000");
    expect(fmtRs(6850)).toBe("Rs. 6,850");
    expect(fmtRs(100000)).toBe("Rs. 1,00,000");
  });

  it("fill throws on a missing parameter instead of printing a hole", () => {
    expect(fill("Flight {flight} on {date}", { flight: "6E 2134", date: "18 Dec" })).toBe("Flight 6E 2134 on 18 Dec");
    expect(() => fill("Flight {flight}", {})).toThrow(/missing parameter/);
  });
});
