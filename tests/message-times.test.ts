// Which date and time means what. The expected values below were written by hand from the wording of each message, not
// copied from what the parser printed. The messages are invented for testing, not real airline messages, and each one is
// shaped differently: a multi-line email, a one-line SMS, a forwarded email with a header, OCR text with its lines out of
// order, a delay, another airline's wording, and two that cannot be told apart.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { evaluate, formFromParsed, timesProblem, TIMES_FIELD } from "../web/src/lib/form";
import { parseMessage } from "../web/src/lib/parseMessage";

const today = { y: 2026, m: 12, d: 20 };
const run = (text: string) => {
  const parsed = parseMessage(text, today);
  return { parsed, ...formFromParsed(parsed), text };
};
const quoted = (text: string, f?: { span: { start: number; end: number } }) => (f ? text.slice(f.span.start, f.span.end) : undefined);

// 1. A multi-line email, header lines and a body. The "Sent:" line is 20/12/2026 09:15; the flight is the next day.
const EMAIL = `From: IndiGo Customer Care <customercare@example.invalid>
Sent: 20/12/2026 09:15
To: Passenger
Subject: Your flight 6E 5011 has been cancelled

Dear Customer,

We regret to inform you that your flight 6E 5011 from Delhi (DEL) to Mumbai (BOM) on 21 Dec 2026 has been cancelled due to operational reasons.

Scheduled departure: 06:40
Scheduled arrival: 08:55

Please visit the airline's website to rebook or request a refund.`;

// 2. A one-line SMS.
const SMS = "SpiceJet: flight SG 8194 BOM-GOI on 22/12/2026 at 14:35 is cancelled. Refund link: spicejet.example";

// 3. A forwarded email with its own header, city names only, a weekday in the date.
const FORWARDED = `---------- Forwarded message ---------
From: Air India <noreply@airindia.example>
Date: Sun, 20 Dec 2026 at 22:05
Subject: About AI 887

Your flight AI 887 from Bengaluru to Delhi on Tuesday, 22 December 2026 has been cancelled.
Departure: 07:10`;

// 4. OCR text: the lines are in a different order, colons are lost, and a value sits on the line after its label.
const OCR = `Flight 6E 774 cancelled
Scheduled arrival 11:20
DEL → HYD
Scheduled departure
09:05
Flight date 23 Dec 2026
Sent 20 Dec 2026 18:42`;

// 5. A delay, with a revised time and the sent time last.
const DELAY = "IndiGo 6E 2341: Your flight from Pune to Kolkata on 24 Dec 2026 is delayed by 3 hours 15 minutes due to dense fog. Scheduled departure 05:50, new departure time 09:05. Sent: 24 Dec 2026 02:10";

// 6. Another airline's wording and date style (dots, "stands", "was due").
const AKASA = "Akasa Air regrets that QP 1331 (Ahmedabad–Delhi), scheduled to depart at 18:25 on 25.12.2026, stands cancelled. Arrival was due 20:10. Message sent on 24.12.2026 at 21:30.";

describe("a multi-line email", () => {
  const r = run(EMAIL);
  it("fills the flight date, the departure and arrival times from their labels, not from the Sent line", () => {
    expect(r.form.dep).toBe("2026-12-21T06:40");
    expect(r.form.arr).toBe("2026-12-21T08:55");
    expect(r.form.dep).not.toContain("2026-12-20");
    expect(quoted(r.text, r.parsed.date)).toBe("21 Dec 2026");
    expect(quoted(r.text, r.parsed.time)).toBe("06:40");
  });
  it("fills 'You were told' from the Sent line", () => {
    expect(r.form.told).toBe("2026-12-20T09:15");
    expect(quoted(r.text, r.parsed.told)).toBe("20/12/2026 09:15");
  });
  it("reads the route from 'from Delhi (DEL) to Mumbai (BOM)', the flight, the airline, the event and the reason", () => {
    expect(r.parsed.from?.value).toBe("DEL");
    expect(r.parsed.to?.value).toBe("BOM");
    expect(r.parsed.flightNumber?.value).toBe("6E 5011");
    expect(r.parsed.airline?.value).toBe("IndiGo");
    expect(r.form.event).toBe("cancellation");
    expect(r.form.reason).toBe("operational reasons");
  });
  it("keeps the line breaks: the spans point into the text as pasted", () => {
    expect(r.text).toContain("\n");
    expect(quoted(r.text, r.parsed.arrival)).toBe("08:55");
  });
  it("is shown with its line breaks, not run together", () => {
    expect(readFileSync("web/src/ui/rows.css", "utf8")).toMatch(/\.message \{[^}]*white-space: pre-wrap/);
  });
  it("gives the same answer when the same email is run together on one line", () => {
    const flat = run(EMAIL.replace(/\n+/g, " "));
    expect(flat.form.dep).toBe(r.form.dep);
    expect(flat.form.arr).toBe(r.form.arr);
    expect(flat.form.told).toBe(r.form.told);
  });
  it("the form is consistent: she was told before the flight left, so no notice is flagged", () => {
    expect(timesProblem(r.form)).toBeNull();
  });
});

describe("a one-line SMS", () => {
  const r = run(SMS);
  it("reads the flight date from 'on 22/12/2026' and the time that sits with the flight", () => {
    expect(r.form.dep).toBe("2026-12-22T14:35");
    expect(r.parsed.from?.value).toBe("BOM");
    expect(r.parsed.to?.value).toBe("GOI");
    expect(r.form.event).toBe("cancellation");
  });
  it("does not invent a told time or an arrival: the message has none", () => {
    expect(r.form.told).toBe("");
    expect(r.form.arr).toBe("");
    expect(r.sources.told).toBeUndefined();
    expect(r.sources.arr).toBeUndefined();
  });
});

describe("a forwarded email with a header", () => {
  const r = run(FORWARDED);
  it("takes 'Date:' as when she was told, in the header's own words", () => {
    expect(r.form.told).toBe("2026-12-20T22:05");
    expect(quoted(r.text, r.parsed.told)).toBe("20 Dec 2026 at 22:05");
  });
  it("takes the flight date from 'on Tuesday, 22 December 2026' and the time from 'Departure:'", () => {
    expect(r.form.dep).toBe("2026-12-22T07:10");
  });
  it("reads a route written with city names only", () => {
    expect(r.parsed.from?.value).toBe("BLR");
    expect(r.parsed.to?.value).toBe("DEL");
  });
});

describe("OCR text with the lines out of order", () => {
  const r = run(OCR);
  it("finds each value by its label, wherever its line is, and across a line break", () => {
    expect(r.form.dep).toBe("2026-12-23T09:05");
    expect(r.form.arr).toBe("2026-12-23T11:20");
    expect(r.form.told).toBe("2026-12-20T18:42");
  });
  it("reads the route and the flight", () => {
    expect(r.parsed.from?.value).toBe("DEL");
    expect(r.parsed.to?.value).toBe("HYD");
    expect(r.parsed.flightNumber?.value).toBe("6E 774");
  });
});

describe("a delay message", () => {
  const r = run(DELAY);
  it("keeps the scheduled time, the revised time and the delay apart", () => {
    expect(r.form.event).toBe("delay");
    expect(r.form.dep).toBe("2026-12-24T05:50");
    expect(r.form.delayed).toBe("2026-12-24T09:05");
    expect(r.parsed.delayMinutes?.value).toBe(195);
  });
  it("takes the trailing Sent line as when she was told, and 'dense fog' as the reason", () => {
    expect(r.form.told).toBe("2026-12-24T02:10");
    expect(r.form.reason).toBe("dense fog");
  });
  it("reads a route written with city names", () => {
    expect(r.parsed.from?.value).toBe("PNQ");
    expect(r.parsed.to?.value).toBe("CCU");
  });
});

describe("another airline's wording", () => {
  const r = run(AKASA);
  it("reads 'scheduled to depart at ... on ...', 'Arrival was due ...' and 'sent on ... at ...'", () => {
    expect(r.parsed.airline?.value).toBe("Akasa Air");
    expect(r.form.dep).toBe("2026-12-25T18:25");
    expect(r.form.arr).toBe("2026-12-25T20:10");
    expect(r.form.told).toBe("2026-12-24T21:30");
  });
  it("reads a bracketed route with city names", () => {
    expect(r.parsed.from?.value).toBe("AMD");
    expect(r.parsed.to?.value).toBe("DEL");
  });
});

describe("what it will not guess", () => {
  it("never takes the first date in the text as the departure: a message whose only date is its Sent line has no departure", () => {
    const r = run("Sent: 20/12/2026 09:15\nYour flight 6E 5011 DEL-BOM has been cancelled.");
    expect(r.form.told).toBe("2026-12-20T09:15");
    expect(r.form.dep).toBe("");
    expect(r.sources.dep).toBeUndefined();
    expect(r.parsed.date).toBeUndefined();
  });
  it("leaves the date empty and says so when two dates could be the flight", () => {
    const r = run("6E 6102 DEL-GOI 26 Dec / 27 Dec cancelled");
    expect(r.parsed.date).toBeUndefined();
    expect(r.parsed.ambiguous).toContain("date");
    expect(r.form.dep).toBe("");
  });
  it("leaves the time empty and says so when two times could be the departure", () => {
    const r = run("Flight 6E 6102 DEL-GOI on 26 Dec, 06:10 or 09:40, has been cancelled");
    expect(r.parsed.time).toBeUndefined();
    expect(r.parsed.ambiguous).toContain("time");
    expect(r.form.dep).toBe("");
    expect(r.parsed.date?.value.d).toBe(26);
  });
  it("ignores a booking date", () => {
    const r = run("Your flight 6E 6102 DEL-GOI, booked on 10 Dec 2026, is cancelled. Scheduled departure: 06:10 on 26 Dec 2026");
    expect(r.form.dep).toBe("2026-12-26T06:10");
  });
  it("tags a field 'from message' only when something in the message gave it", () => {
    for (const text of [EMAIL, SMS, FORWARDED, OCR, DELAY, AKASA]) {
      const r = run(text);
      for (const key of ["dep", "arr", "told"] as const) if (r.sources[key] === "message") expect(r.form[key], key).not.toBe("");
      for (const key of Object.keys(r.sources) as (keyof typeof r.sources)[]) if (r.sources[key] === "message") expect(r.form[key], String(key)).not.toBe("");
    }
  });
});

describe("routes", () => {
  it.each([
    ["from Delhi (DEL) to Mumbai (BOM)", "DEL", "BOM"],
    ["Flight 6E 100 DEL-BOM cancelled", "DEL", "BOM"],
    ["Flight 6E 100 DEL to BOM cancelled", "DEL", "BOM"],
    ["Your Chennai to Kolkata flight 6E 100 is cancelled", "MAA", "CCU"],
  ])("%s", (text, from, to) => {
    const p = parseMessage(text, today);
    expect(p.from?.value).toBe(from);
    expect(p.to?.value).toBe(to);
  });
  it("does not read a three-letter word that is not an airport as a route", () => {
    const p = parseMessage("Flight 6E 100 is cancelled. THE-AND offer ends soon", today);
    expect(p.from).toBeUndefined();
    expect(p.to).toBeUndefined();
  });
});

describe("times that do not fit together", () => {
  // A cancellation "sent" at 18:00 for a flight that left at 06:00 the same day.
  const msg = "Sent: 21/12/2026 18:00\nFlight 6E 5011 DEL-BOM on 21 Dec 2026 has been cancelled. Scheduled departure: 06:00. Scheduled arrival: 08:30.";
  const r = run(msg);
  it("is flagged", () => {
    expect(r.form.told).toBe("2026-12-21T18:00");
    expect(r.form.dep).toBe("2026-12-21T06:00");
    expect(timesProblem(r.form)).toBe("told_after_departure");
  });
  it("is refused with no result and no notice period worked out", () => {
    const { decision } = evaluate(r.form);
    expect(decision.status).toBe("rejected");
    if (decision.status === "rejected") expect(decision.invalid.map((i) => i.field)).toEqual([TIMES_FIELD]);
    expect(JSON.stringify(decision)).not.toMatch(/noticeMinutes|hoursBefore|notice/i);
  });
  it("is fine again once the passenger corrects the sent time", () => {
    const fixed = { ...r.form, told: "2026-12-20T18:00" };
    expect(timesProblem(fixed)).toBeNull();
  });
});
