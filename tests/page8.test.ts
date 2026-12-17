// The 18 test cases from page 8 of the build book, run against the real CAR text.
//
// Each case records what the book expected. Where the real text gives a different
// result, `bookHolds` is the book's literal expectation, and the test asserts that
// it does NOT hold, so every divergence is machine-checked and listed below.
//
// Divergences from the book (see also the summary in the commit message):
//   1,2,3,4,7  Cash is "conditional", not flat. "Operational reasons" and "crew
//              unavailability" are not in CAR 1.4 or 1.5, so the cause is unclear
//              and the cash reads "if the airline can't show extraordinary circumstances".
//   5          No cash, but the basis is 3.3.1/3.3.2 (told 24 hours or more before), not 3.3.4.
//   6          No cash under 3.3.4 and 1.5. The book's "meals and hotel excused" is 3.4.4,
//              which is written for delays; for a cancellation the CAR is silent, so meals
//              are "not promised", not "excused".
//   9,11,12    Meals (and hotel in 12) are conditional: unclear cause, and 3.8.1(b) says
//              hotel "when necessary".

import { describe, expect, it } from "vitest";
import { decide, defaultRules } from "../rules";
import { DEP, at, cancellation, clauseIds, delay, deniedBoarding, find, run } from "./helpers";
import type { Facts, Outcome } from "../rules";

interface Case {
  n: number;
  situation: string;
  book: string;
  facts: Facts;
  /** What the real text gives. */
  expectReal: (o: Outcome) => void;
  /** The book's literal expectation, only for cases that diverge. */
  bookHolds?: (o: Outcome) => boolean;
}

const night = "2026-12-18T23:30:00+05:30";

const cases: Case[] = [
  {
    n: 1,
    situation: "Cancelled, told 3 h 20 min before, 'operational reasons', block 2 h 50 min, fare unknown",
    book: "Refund or another flight + up to 10,000",
    facts: cancellation({ noticeMin: 200, blockMin: 170, reason: "Due to operational reasons your flight stands cancelled" }),
    expectReal: (o) => {
      expect(o.derived.noticeMinutes).toBe(200);
      expect(o.derived.blockMinutes).toBe(170);
      expect(o.derived.cause.class).toBe("unclear");
      expect(find(o, "refund_or_alternate").status).toBe("owed");
      const cash = find(o, "cash_compensation");
      expect(cash.status).toBe("conditional");
      expect(cash.conditions).toContain("airline_cannot_show_extraordinary_circumstances");
      expect(cash.tierId).toBe("3.3.2(c)");
      expect(cash.amount).toMatchObject({ inr: 10000, upTo: true });
      expect(cash.withFullRefund).toBe(true);
    },
    bookHolds: (o) => find(o, "cash_compensation").status === "owed",
  },
  {
    n: 2,
    situation: "Same, base fare plus fuel 6,850",
    book: "Refund or another flight + 6,850",
    facts: cancellation({ noticeMin: 200, blockMin: 170, reason: "operational reasons", fare: 6850 }),
    expectReal: (o) => {
      const cash = find(o, "cash_compensation");
      expect(cash.amount).toMatchObject({ inr: 6850, upTo: false, tableInr: 10000, fareCapInr: 6850 });
      expect(cash.status).toBe("conditional");
    },
    bookHolds: (o) => find(o, "cash_compensation").status === "owed",
  },
  {
    n: 3,
    situation: "Same, block 55 min",
    book: "Refund or another flight + up to 5,000",
    facts: cancellation({ noticeMin: 200, blockMin: 55, reason: "operational reasons" }),
    expectReal: (o) => {
      const cash = find(o, "cash_compensation");
      expect(cash.tierId).toBe("3.3.2(a)");
      expect(cash.amount).toMatchObject({ inr: 5000, upTo: true });
    },
    bookHolds: (o) => find(o, "cash_compensation").status === "owed",
  },
  {
    n: 4,
    situation: "Same, block 1 h 35 min",
    book: "Refund or another flight + up to 7,500",
    facts: cancellation({ noticeMin: 200, blockMin: 95, reason: "operational reasons" }),
    expectReal: (o) => {
      const cash = find(o, "cash_compensation");
      expect(cash.tierId).toBe("3.3.2(b)");
      expect(cash.amount).toMatchObject({ inr: 7500, upTo: true });
    },
    bookHolds: (o) => find(o, "cash_compensation").status === "owed",
  },
  {
    n: 5,
    situation: "Cancelled, told 3 days before, 'operational reasons'",
    book: "Refund or another flight; no cash (book cites 3.3.4)",
    facts: cancellation({ noticeMin: 3 * 24 * 60, blockMin: 170, reason: "operational reasons" }),
    expectReal: (o) => {
      expect(o.derived.informedPer331).toBe(true);
      expect(find(o, "refund_or_alternate").status).toBe("owed");
      const cash = find(o, "cash_compensation");
      expect(cash.status).toBe("not_owed");
      expect(cash.reasons).toEqual(["informed_in_time"]);
      expect(clauseIds(cash)).toEqual(["3.3.1", "3.3.2"]);
    },
    // The outcome matches; the book's clause (3.3.4) does not.
    bookHolds: (o) => clauseIds(find(o, "cash_compensation")).includes("3.3.4"),
  },
  {
    n: 6,
    situation: "Cancelled, told 2 hours before, 'due to dense fog at Delhi'",
    book: "Refund or another flight; no cash; says meals and hotel may not be owed for weather",
    facts: cancellation({ noticeMin: 120, blockMin: 170, reason: "due to dense fog at Delhi" }),
    expectReal: (o) => {
      expect(o.derived.cause.class).toBe("outside_control");
      expect(find(o, "refund_or_alternate").status).toBe("owed");
      // The refund rests on 3.3.1 alone: 3.3.2 is the compensation clause and 3.3.4 removes it here.
      expect(clauseIds(find(o, "refund_or_alternate"))).toEqual(["3.3.1"]);
      const cash = find(o, "cash_compensation");
      expect(cash.status).toBe("not_owed");
      expect(cash.reasons).toEqual(["cause_outside_airline_control"]);
      expect(clauseIds(cash)).toEqual(["3.3.4", "1.5"]);
      const fac = find(o, "airport_facilities");
      expect(fac.status).toBe("not_promised");
      expect(fac.reasons).toContain("car_silent_on_cancellation_facilities");
      expect(o.entitlements.some((e) => e.kind === "hotel")).toBe(false);
    },
    // The book says meals and hotel are excused under 3.4.4. That clause is for delays.
    bookHolds: (o) => clauseIds(find(o, "airport_facilities")).includes("3.4.4"),
  },
  {
    n: 7,
    situation: "Cancelled, told 5 hours before, 'crew unavailability' (block 1 h 35 min chosen)",
    book: "Airline-caused: cash tier by block time",
    facts: cancellation({ noticeMin: 300, blockMin: 95, reason: "crew unavailability" }),
    expectReal: (o) => {
      expect(o.derived.cause.class).toBe("unclear");
      expect(o.derived.cause.unclearPhrases).toContain("crew unavailability");
      const cash = find(o, "cash_compensation");
      expect(cash.tierId).toBe("3.3.2(b)");
      expect(cash.status).toBe("conditional");
    },
    bookHolds: (o) => o.derived.cause.class === "airline_caused",
  },
  {
    n: 8,
    situation: "Cancelled, told 4 hours before, reason not stated (block 2 h 50 min chosen)",
    book: "Unclear: refund certain; cash 'if the airline can't show weather or ATC'",
    facts: cancellation({ noticeMin: 240, blockMin: 170, reason: null }),
    expectReal: (o) => {
      expect(o.derived.cause).toMatchObject({ class: "unclear", reasonGiven: false });
      expect(find(o, "refund_or_alternate").status).toBe("owed");
      const cash = find(o, "cash_compensation");
      expect(cash.status).toBe("conditional");
      expect(cash.amount).toMatchObject({ inr: 10000, upTo: true });
    },
  },
  {
    n: 9,
    situation: "Delayed 2 h 15 min, block 2 h 10 min (no reason, checked in on time)",
    book: "Meals",
    facts: delay({ delayMin: 135, blockMin: 130, checkedIn: true }),
    expectReal: (o) => {
      const meals = find(o, "meals");
      expect(meals.threshold).toEqual({ delayMinutes: 120, inclusive: true });
      expect(meals.status).toBe("conditional");
      expect(meals.conditions).toEqual(["airline_cannot_show_extraordinary_circumstances"]);
    },
    bookHolds: (o) => find(o, "meals").status === "owed",
  },
  {
    n: 10,
    situation: "Delayed 2 h 15 min, block 3 h",
    book: "Nothing yet; meals from 3 hours",
    facts: delay({ delayMin: 135, blockMin: 180, checkedIn: true }),
    expectReal: (o) => {
      const meals = find(o, "meals");
      expect(meals.status).toBe("not_yet");
      expect(meals.threshold).toEqual({ delayMinutes: 180, inclusive: true });
      expect(find(o, "hotel").status).toBe("not_yet");
      expect(find(o, "refund_or_alternate").status).toBe("not_yet");
    },
  },
  {
    n: 11,
    situation: "Delayed 7 hours, domestic, scheduled 06:00 (no reason, checked in on time)",
    book: "Meals; another flight within 6 hours or a refund",
    facts: delay({ delayMin: 420, blockMin: 170, domestic: true, checkedIn: true }),
    expectReal: (o) => {
      expect(find(o, "meals").status).toBe("conditional");
      const alt = find(o, "refund_or_alternate");
      expect(alt.status).toBe("owed");
      expect(clauseIds(alt)).toEqual(["3.4.2"]);
      expect(find(o, "hotel").status).toBe("not_yet");
    },
    bookHolds: (o) => find(o, "meals").status === "owed",
  },
  {
    n: 12,
    situation: "Delayed 7 hours, scheduled 23:30, 'technical snag', domestic",
    book: "Meals; flight or refund; hotel and transfers",
    facts: delay({ delayMin: 420, blockMin: 170, dep: night, reason: "technical snag", domestic: true, checkedIn: true }),
    expectReal: (o) => {
      expect(o.derived.departsInNightWindow).toBe(true);
      expect(o.derived.cause.class).toBe("unclear");
      expect(find(o, "meals").status).toBe("conditional");
      expect(find(o, "refund_or_alternate").status).toBe("owed");
      const hotel = find(o, "hotel");
      expect(hotel.status).toBe("conditional");
      expect(hotel.conditions).toContain("hotel_when_necessary");
      expect(clauseIds(hotel)).toContain("3.4.3");
    },
    bookHolds: (o) => find(o, "hotel").status === "owed",
  },
  {
    n: 13,
    situation: "Cancelled, told 3 hours before, 'technical reasons', no contact details given at booking",
    book: "Refund or another flight; no cash (3.3.3)",
    facts: cancellation({ noticeMin: 180, blockMin: 170, reason: "technical reasons", contact: false }),
    expectReal: (o) => {
      const refund = find(o, "refund_or_alternate");
      expect(refund.status).toBe("owed");
      expect(clauseIds(refund)).toContain("3.3.3");
      const cash = find(o, "cash_compensation");
      expect(cash.status).toBe("not_owed");
      expect(cash.reasons).toEqual(["no_contact_information"]);
      expect(clauseIds(cash)).toEqual(["3.3.3"]);
    },
  },
  {
    n: 14,
    situation: "Denied boarding, rebooked 40 minutes later",
    book: "No cash",
    facts: deniedBoarding({ altMin: 40, overbooked: true }),
    expectReal: (o) => {
      const cash = find(o, "cash_compensation");
      expect(cash.status).toBe("not_owed");
      expect(cash.reasons).toEqual(["alternate_within_one_hour"]);
    },
  },
  {
    n: 15,
    situation: "Denied boarding, rebooked 9 hours later",
    book: "Up to 10,000",
    facts: deniedBoarding({ altMin: 9 * 60, overbooked: true }),
    expectReal: (o) => {
      const cash = find(o, "cash_compensation");
      expect(cash.status).toBe("owed");
      expect(cash.tierId).toBe("3.2.2(a)");
      expect(cash.amount).toMatchObject({ inr: 10000, upTo: true });
    },
  },
  {
    n: 16,
    situation: "Denied boarding, rebooked 30 hours later",
    book: "Up to 20,000",
    facts: deniedBoarding({ altMin: 30 * 60, overbooked: true }),
    expectReal: (o) => {
      const cash = find(o, "cash_compensation");
      expect(cash.status).toBe("owed");
      expect(cash.tierId).toBe("3.2.2(b)");
      expect(cash.amount).toMatchObject({ inr: 20000, upTo: true });
    },
  },
  {
    n: 17,
    situation: "Cancelled, departure 23:50, told 00:20 (30 minutes after departure), 'operational reasons'",
    book: "Notice is negative: treat as told at the gate, under 24 hours",
    facts: {
      ...cancellation({ noticeMin: 0, blockMin: 140, dep: "2026-12-18T23:50:00+05:30", reason: "operational reasons" }),
      toldAt: "2026-12-19T00:20:00+05:30",
    },
    expectReal: (o) => {
      expect(o.derived.noticeMinutes).toBe(-30);
      expect(o.derived.effectiveNoticeMinutes).toBe(0);
      expect(o.derived.toldAfterDeparture).toBe(true);
      expect(o.derived.informedPer331).toBe(false);
      const cash = find(o, "cash_compensation");
      expect(cash.status).toBe("conditional");
      expect(cash.amount).toMatchObject({ inr: 10000, upTo: true });
    },
  },
];

describe("page 8 test cases against the real CAR text", () => {
  for (const c of cases) {
    it(`${c.n}. ${c.situation}`, () => {
      c.expectReal(run(c.facts));
    });
    if (c.bookHolds) {
      it(`${c.n}. diverges from the book: "${c.book}" does not hold as written`, () => {
        expect(c.bookHolds!(run(c.facts))).toBe(false);
      });
    }
  }

  it("18. missing scheduled departure is rejected and asks for it by name", () => {
    const facts = cancellation({ noticeMin: 200, blockMin: 170, reason: "operational reasons" });
    delete facts.scheduledDeparture;
    const d = decide(facts, defaultRules);
    expect(d.status).toBe("rejected");
    if (d.status === "rejected") {
      expect(d.missing).toEqual(["scheduledDeparture"]);
      expect(d.invalid).toEqual([]);
    }
  });

  it("covers all 18 cases (17 here plus the rejection)", () => {
    expect(cases.map((c) => c.n)).toEqual(Array.from({ length: 17 }, (_, i) => i + 1));
  });

  it("uses the book's flight: Fri 18 Dec 2026, 06:00 IST", () => {
    expect(DEP).toBe(at("2026-12-18T00:00:00+05:30", 360));
  });
});
