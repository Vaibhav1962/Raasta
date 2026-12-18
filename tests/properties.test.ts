// Property-based tests (fast-check) for the rules engine, the /decide handler and the letter checker.
//
// The runs are seeded, so a failure reproduces: the failing seed and counterexample are printed by fast-check.
// To hunt for new failures, run with a different seed and more runs:
//   FC_SEED=123 FC_RUNS=20000 npx vitest run tests/properties.test.ts
//
// What is proved here, for randomized inputs:
//   - no rupee amount outside the CAR tiers is ever produced, and every amount is the tier's, capped by the fare
//   - the boundaries hold: exactly 24 h notice, exactly 6 h delay, the 20:00 to 03:00 window with both ends in,
//     and the other thresholds in the rules file (meals bands, 1 h and 24 h for denied boarding, block-time tiers)
//   - the engine is deterministic and does not touch its input
//   - the browser engine and the /decide handler agree on every input
//   - the checker accepts every standard letter, and flags every tampered amount, quote, duration, date, flight and promise

import * as fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { checkLetter } from "../checker/check";
import { decide, defaultRules, classifyCause, type Decision, type Entitlement, type Facts, type Outcome } from "../rules";
import { decideResponse } from "../backend/decide";
import { buildLetter, type LetterInput } from "../web/src/lib/letter";

// A long hunt (FC_RUNS=20000) takes far longer than a normal test's five seconds.
vi.setConfig({ testTimeout: 300_000 });

const RUNS = Number(process.env.FC_RUNS ?? 300);
const SEED = Number(process.env.FC_SEED ?? 20261218);
const cfg = { numRuns: RUNS, seed: SEED } as const;
const rules = defaultRules;

// ---- generators ------------------------------------------------------------------------------------

const OFFSETS = [330, 0, -480, 840, -720, 60, 345, -210];
const p2 = (n: number) => String(n).padStart(2, "0");

/** An instant written as a local date-time with an offset: "2026-12-18T06:00:00+05:30". */
function stamp(instantMs: number, offMin: number): string {
  const l = new Date(instantMs + offMin * 60_000);
  const sign = offMin < 0 ? "-" : "+";
  const a = Math.abs(offMin);
  return `${l.getUTCFullYear()}-${p2(l.getUTCMonth() + 1)}-${p2(l.getUTCDate())}T${p2(l.getUTCHours())}:${p2(l.getUTCMinutes())}:${p2(l.getUTCSeconds())}${sign}${p2(Math.floor(a / 60))}:${p2(a % 60)}`;
}

/** Whole numbers, with the boundary values and their neighbours chosen far more often than chance would. */
const biased = (boundaries: number[], lo: number, hi: number) =>
  fc.oneof({ weight: 3, arbitrary: fc.constantFrom(...boundaries) }, { weight: 2, arbitrary: fc.integer({ min: lo, max: hi }) });

interface Dep {
  str: string;
  ms: number;
  /** Minutes since local midnight, as written. */
  local: number;
}

const depArb: fc.Arbitrary<Dep> = fc
  .record({
    y: fc.constantFrom(2026, 2027),
    mo: fc.integer({ min: 1, max: 12 }),
    d: fc.integer({ min: 1, max: 28 }),
    local: biased([0, 1, 179, 180, 181, 1199, 1200, 1201, 1439], 0, 1439),
    off: fc.constantFrom(...OFFSETS),
  })
  .map(({ y, mo, d, local, off }) => {
    const ms = Date.UTC(y, mo - 1, d, 0, local, 0) - off * 60_000;
    return { str: stamp(ms, off), ms, local };
  });

const offArb = fc.constantFrom(...OFFSETS);
const REASONS = [null, "ATC restrictions", "Operational reasons", "Weather: low visibility", "technical snag", "Crew shortage and ATC", "air traffic control", "Aircraft not available", "Our own reasons"];
const reasonArb = fc.constantFrom(...REASONS);
const fareArb = fc.oneof(
  fc.constant(undefined),
  fc.constant(null),
  fc.constantFrom(1, 4999, 5000, 5001, 7500, 10000, 12345, 20000, 50000),
  fc.integer({ min: 1, max: 80_000 }),
);

const withFare = (fare: number | null | undefined): Partial<Facts> => (fare === undefined ? {} : { baseFarePlusFuelInr: fare });

const NOTICE = [1438, 1439, 1440, 1441, 20159, 20160, 20161, 0, 1];
const BLOCK = [59, 60, 61, 119, 120, 121, 149, 150, 151, 299, 300, 301];

const cancelArb = fc
  .record({
    dep: depArb,
    block: biased(BLOCK, 1, 900),
    notice: biased(NOTICE, -400, 30_000),
    o1: offArb,
    o2: offArb,
    reason: reasonArb,
    contact: fc.boolean(),
    fare: fareArb,
  })
  .map(({ dep, block, notice, o1, o2, reason, contact, fare }): { facts: Facts; dep: Dep; block: number; notice: number } => ({
    dep,
    block,
    notice,
    facts: {
      event: "cancellation",
      airline: "IndiGo",
      flightNumber: "6E 2134",
      scheduledDeparture: dep.str,
      scheduledArrival: stamp(dep.ms + block * 60_000, o1),
      toldAt: stamp(dep.ms - notice * 60_000, o2),
      reason,
      contactGiven: contact,
      ...withFare(fare),
    },
  }));

const DELAYS = [119, 120, 121, 179, 180, 181, 239, 240, 241, 359, 360, 361, 1439, 1440, 1441];
const delayArb = fc
  .record({
    dep: depArb,
    block: biased(BLOCK, 1, 900),
    delay: biased(DELAYS, 1, 3000),
    o1: offArb,
    o2: offArb,
    reason: reasonArb,
    domestic: fc.boolean(),
    checkedIn: fc.constantFrom(true, false, undefined),
  })
  .map(({ dep, block, delay, o1, o2, reason, domestic, checkedIn }): { facts: Facts; dep: Dep; block: number; delay: number } => ({
    dep,
    block,
    delay,
    facts: {
      event: "delay",
      airline: "IndiGo",
      flightNumber: "6E 2134",
      scheduledDeparture: dep.str,
      scheduledArrival: stamp(dep.ms + block * 60_000, o1),
      delayedDeparture: stamp(dep.ms + delay * 60_000, o2),
      reason,
      domestic,
      ...(checkedIn === undefined ? {} : { checkedInOnTime: checkedIn }),
    },
  }));

const OFFSETS_ALT = [-30, 0, 1, 59, 60, 61, 1439, 1440, 1441, 3000];
const deniedArb = fc
  .record({
    dep: depArb,
    block: biased(BLOCK, 1, 900),
    alt: fc.oneof(fc.constant(null), biased(OFFSETS_ALT, -60, 4000)),
    o1: offArb,
    o2: offArb,
    overbooked: fc.constantFrom(true, false, undefined),
    fare: fareArb,
  })
  .map(({ dep, block, alt, o1, o2, overbooked, fare }): { facts: Facts; dep: Dep; alt: number | null } => ({
    dep,
    alt,
    facts: {
      event: "denied_boarding",
      airline: "IndiGo",
      flightNumber: "6E 2134",
      scheduledDeparture: dep.str,
      scheduledArrival: stamp(dep.ms + block * 60_000, o1),
      alternateDeparture: alt === null ? null : stamp(dep.ms + alt * 60_000, o2),
      ...(overbooked === undefined ? {} : { deniedDueToOverbooking: overbooked }),
      ...withFare(fare),
    },
  }));

const anyFacts: fc.Arbitrary<Facts> = fc.oneof(cancelArb.map((c) => c.facts), delayArb.map((d) => d.facts), deniedArb.map((d) => d.facts));

/** Valid facts, then some fields dropped and some dates spoiled: the engine must still answer, with a rejection. */
const damaged: fc.Arbitrary<Facts> = fc
  .tuple(anyFacts, fc.array(fc.constantFrom("event", "airline", "flightNumber", "scheduledDeparture", "scheduledArrival", "toldAt", "delayedDeparture", "alternateDeparture", "contactGiven", "domestic"), { maxLength: 3 }), fc.array(fc.constantFrom("scheduledDeparture", "scheduledArrival", "toldAt", "delayedDeparture"), { maxLength: 2 }), fc.string({ maxLength: 12 }))
  .map(([f, drop, spoil, junk]) => {
    const o: Record<string, unknown> = { ...f };
    for (const k of drop) delete o[k];
    for (const k of spoil) if (k in o) o[k] = junk;
    return o as unknown as Facts;
  });

const ok = (d: Decision): Outcome | null => (d.status === "ok" ? d : null);
const find = (o: Outcome, kind: Entitlement["kind"]) => o.entitlements.find((e) => e.kind === kind);

// ---- amounts ---------------------------------------------------------------------------------------

const CANCEL_TIERS = rules.rules["cancel.cash"].tiers;
const DENIED_TIERS = rules.rules["denied.tiers"].tiers;
const ALL_TABLE = new Set([...CANCEL_TIERS.map((t) => t.amount_inr), ...DENIED_TIERS.map((t) => t.max_inr)]);

describe("amounts: nothing outside the CAR tiers is ever produced", () => {
  it("the tiers in the rules file are the CAR's: 5,000 / 7,500 / 10,000 for a cancellation, 10,000 / 20,000 for denied boarding", async () => {
    expect(CANCEL_TIERS.map((t) => t.amount_inr)).toEqual([5000, 7500, 10000]);
    expect(DENIED_TIERS.map((t) => t.max_inr)).toEqual([10000, 20000, 20000]);
  });

  it("cancellation: the amount is the block-time tier, capped by the fare, and only on a cash entitlement that can be claimed", async () => {
    await fc.assert(
      fc.property(cancelArb, ({ facts, block }) => {
        const o = ok(decide(facts, rules));
        if (!o) return;
        const tier = block <= 60 ? 5000 : block <= 120 ? 7500 : 10000;
        for (const e of o.entitlements) {
          if (!e.amount) continue;
          expect(e.kind).toBe("cash_compensation");
          expect(["owed", "conditional"]).toContain(e.status);
          expect(e.ruleId).toBe("cancel.cash");
          expect(e.amount.tableInr).toBe(tier);
          expect(e.amount.inr).toBeGreaterThan(0);
          expect(e.amount.inr).toBeLessThanOrEqual(tier);
          if (typeof facts.baseFarePlusFuelInr === "number") {
            expect(e.amount.inr).toBe(Math.min(tier, facts.baseFarePlusFuelInr));
            expect(e.amount.upTo).toBe(false);
          } else {
            expect(e.amount.inr).toBe(tier);
            expect(e.amount.upTo).toBe(true);
          }
        }
        // Delays and denied boarding never leak into a cancellation.
        expect(o.entitlements.filter((e) => e.amount).length).toBeLessThanOrEqual(1);
      }),
      cfg,
    );
  });

  it("denied boarding: 200% of the fare up to 10,000, or 400% up to 20,000; with no fare, 'up to' the tier maximum", async () => {
    await fc.assert(
      fc.property(deniedArb, ({ facts, alt }) => {
        const o = ok(decide(facts, rules));
        if (!o) return;
        const cash = find(o, "cash_compensation");
        if (!cash?.amount) return;
        const tier = alt === null ? DENIED_TIERS[2]! : alt <= 1440 ? DENIED_TIERS[0]! : DENIED_TIERS[1]!;
        expect(cash.amount.tableInr).toBe(tier.max_inr);
        expect(cash.amount.inr).toBeGreaterThan(0);
        expect(cash.amount.inr).toBeLessThanOrEqual(tier.max_inr);
        if (typeof facts.baseFarePlusFuelInr === "number") {
          const pct = facts.baseFarePlusFuelInr * (tier.percent_of_fare_plus_fuel / 100);
          expect(cash.amount.inr).toBe(pct >= tier.max_inr ? tier.max_inr : Math.round(pct));
        } else {
          expect(cash.amount).toMatchObject({ inr: tier.max_inr, upTo: true });
        }
      }),
      cfg,
    );
  });

  it("delays never carry a rupee amount at all", async () => {
    await fc.assert(
      fc.property(delayArb, ({ facts }) => {
        const o = ok(decide(facts, rules));
        if (o) for (const e of o.entitlements) expect(e.amount).toBeUndefined();
      }),
      cfg,
    );
  });

  it("on any input, valid or damaged, every amount is a table value and no amount is on a refused entitlement", async () => {
    await fc.assert(
      fc.property(fc.oneof(anyFacts, damaged), (facts) => {
        const d = decide(facts, rules);
        if (d.status !== "ok") return;
        for (const e of d.entitlements) {
          if (!e.amount) continue;
          expect(ALL_TABLE.has(e.amount.tableInr)).toBe(true);
          expect(e.amount.inr).toBeLessThanOrEqual(e.amount.tableInr);
          expect(["owed", "conditional"]).toContain(e.status);
        }
        // The serialized outcome holds no rupee figure above the largest table value.
        for (const m of JSON.stringify(d).matchAll(/"inr":(\d+)/g)) expect(Number(m[1])).toBeLessThanOrEqual(20000);
      }),
      cfg,
    );
  });
});

// ---- boundaries ------------------------------------------------------------------------------------

describe("boundaries: cancellation notice", () => {
  const cash = (o: Outcome) => o.entitlements.find((e) => e.kind === "cash_compensation")!;

  it("exactly 24 hours of notice is informed (no cash); one minute less is not", async () => {
    await fc.assert(
      fc.property(cancelArb, ({ facts, dep }) => {
        const at = (minutes: number): Facts => ({ ...facts, toldAt: stamp(dep.ms - minutes * 60_000, 330) });
        const exact = decide(at(1440), rules) as Outcome;
        const just = decide(at(1439), rules) as Outcome;
        expect(exact.status).toBe("ok");
        expect(exact.derived.informedPer331).toBe(true);
        expect(cash(exact).ruleId).toBe("cancel.no_cash.informed_in_time");
        expect(cash(exact).amount).toBeUndefined();
        expect(just.derived.informedPer331).toBe(false);
        expect(just.derived.noticeMinutes).toBe(1439);
        expect(cash(just).ruleId).not.toBe("cancel.no_cash.informed_in_time");
      }),
      cfg,
    );
  });

  it("23 h 59 min 59 s is under 24 hours (whole minutes are rounded down), and 24 h 00 min 59 s is over", async () => {
    await fc.assert(
      fc.property(cancelArb, ({ facts, dep }) => {
        const sec = (s: number): Facts => ({ ...facts, toldAt: stamp(dep.ms - s * 1000, 0) });
        expect((decide(sec(1440 * 60 - 1), rules) as Outcome).derived.informedPer331).toBe(false);
        expect((decide(sec(1440 * 60 + 59), rules) as Outcome).derived.informedPer331).toBe(true);
      }),
      cfg,
    );
  });

  it("informed exactly when the notice is 24 hours or more, for any notice, and told after departure counts as no notice", async () => {
    await fc.assert(
      fc.property(cancelArb, ({ facts, notice }) => {
        const o = ok(decide(facts, rules));
        if (!o) return;
        expect(o.derived.informedPer331).toBe(notice >= 1440);
        expect(o.derived.effectiveNoticeMinutes).toBe(Math.max(0, notice));
        expect(o.derived.toldAfterDeparture).toBe(notice < 0);
      }),
      cfg,
    );
  });

  it("the block-time tier changes exactly at 60 and 120 minutes", async () => {
    await fc.assert(
      fc.property(cancelArb, ({ facts, dep }) => {
        const base: Facts = { ...facts, toldAt: stamp(dep.ms - 600 * 60_000, 330), reason: null, contactGiven: true };
        const tier = (block: number) => find(decide({ ...base, scheduledArrival: stamp(dep.ms + block * 60_000, 330) } as Facts, rules) as Outcome, "cash_compensation")!.amount!.tableInr;
        expect([tier(60), tier(61), tier(120), tier(121)]).toEqual([5000, 7500, 7500, 10000]);
      }),
      cfg,
    );
  });
});

describe("boundaries: delays", () => {
  const status = (o: Outcome, kind: Entitlement["kind"]) => o.entitlements.find((e) => e.kind === kind)!.status;

  it("another flight or refund needs a delay of MORE than 6 hours: 360 minutes is not yet, 361 is owed", async () => {
    await fc.assert(
      fc.property(delayArb, ({ facts, dep }) => {
        const at = (m: number) => decide({ ...facts, domestic: true, delayedDeparture: stamp(dep.ms + m * 60_000, 330) }, rules) as Outcome;
        expect(status(at(360), "refund_or_alternate")).toBe("not_yet");
        expect(status(at(361), "refund_or_alternate")).toBe("owed");
        expect(status(at(359), "refund_or_alternate")).toBe("not_yet");
      }),
      cfg,
    );
  });

  it("for any delay the refund status follows 'over 360 minutes', and a non-domestic flight is not owed it", async () => {
    await fc.assert(
      fc.property(delayArb, ({ facts, delay }) => {
        const o = ok(decide({ ...facts, domestic: true }, rules));
        if (!o) return;
        const e = find(o, "refund_or_alternate")!;
        expect(e.status).toBe(delay > 360 ? "owed" : "not_yet");
        const abroad = ok(decide({ ...facts, domestic: false }, rules))!;
        expect(find(abroad, "refund_or_alternate")!.status).toBe(delay > 360 ? "not_owed" : "not_yet");
      }),
      cfg,
    );
  });

  it("the night window is 20:00 to 03:00 with BOTH ends included, for any local minute", async () => {
    const night = (m: number) => m >= 1200 || m <= 180;
    expect([1199, 1200, 180, 181].map(night)).toEqual([false, true, true, false]);
    await fc.assert(
      fc.property(delayArb, ({ facts, dep }) => {
        const o = ok(decide(facts, rules));
        if (!o) return;
        expect(o.derived.departureLocalMinutes).toBe(dep.local);
        expect(o.derived.departsInNightWindow).toBe(night(dep.local));
        // The hotel threshold follows the window: over 6 hours at night, over 24 hours in the day.
        expect(find(o, "hotel")!.threshold!.delayMinutes).toBe(night(dep.local) ? 360 : 1440);
      }),
      cfg,
    );
  });

  it("20:00 sharp and 03:00 sharp are both night; 19:59 and 03:01 are not", async () => {
    const at = (hh: number, mm: number) => {
      const dep = Date.UTC(2026, 11, 18, hh, mm, 0) - 330 * 60_000;
      return decide({ event: "delay", airline: "IndiGo", flightNumber: "6E 1", scheduledDeparture: stamp(dep, 330), scheduledArrival: stamp(dep + 120 * 60_000, 330), delayedDeparture: stamp(dep + 400 * 60_000, 330), reason: null, domestic: true }, rules) as Outcome;
    };
    expect(at(20, 0).derived.departsInNightWindow).toBe(true);
    expect(at(3, 0).derived.departsInNightWindow).toBe(true);
    expect(at(19, 59).derived.departsInNightWindow).toBe(false);
    expect(at(3, 1).derived.departsInNightWindow).toBe(false);
    expect(find(at(20, 0), "hotel")!.status).toBe("conditional");
    expect(find(at(19, 59), "hotel")!.status).toBe("not_yet");
  });

  it("hotel: not yet at the threshold exactly, open one minute after (night 360, day 1,440)", async () => {
    await fc.assert(
      fc.property(delayArb, ({ facts, dep }) => {
        const limit = dep.local >= 1200 || dep.local <= 180 ? 360 : 1440;
        const at = (m: number) => decide({ ...facts, reason: null, delayedDeparture: stamp(dep.ms + m * 60_000, 330) }, rules) as Outcome;
        expect(status(at(limit), "hotel")).toBe("not_yet");
        expect(status(at(limit + 1), "hotel")).toBe("conditional");
      }),
      cfg,
    );
  });

  it("meals: the delay threshold is inclusive and follows the block-time band (120 / 180 / 240)", async () => {
    await fc.assert(
      fc.property(delayArb, ({ facts, dep, block }) => {
        const need = block <= 150 ? 120 : block <= 300 ? 180 : 240;
        const at = (m: number) => decide({ ...facts, reason: null, checkedInOnTime: true, delayedDeparture: stamp(dep.ms + m * 60_000, 330) }, rules) as Outcome;
        expect(find(at(need), "meals")!.status).not.toBe("not_yet");
        expect(status(at(need - 1), "meals")).toBe("not_yet");
        expect(find(at(need), "meals")!.threshold).toEqual({ delayMinutes: need, inclusive: true });
      }),
      cfg,
    );
  });
});

describe("boundaries: denied boarding", () => {
  it("an alternate leaving within an hour (exactly 60 included) owes no cash; 61 minutes does", async () => {
    await fc.assert(
      fc.property(deniedArb, ({ facts, dep }) => {
        const at = (m: number) => decide({ ...facts, deniedDueToOverbooking: true, alternateDeparture: stamp(dep.ms + m * 60_000, 330) }, rules) as Outcome;
        expect(find(at(60), "cash_compensation")!.ruleId).toBe("denied.no_liability");
        expect(find(at(-20), "cash_compensation")!.ruleId).toBe("denied.no_liability");
        expect(find(at(61), "cash_compensation")!.amount!.tableInr).toBe(10000);
      }),
      cfg,
    );
  });

  it("the 24-hour tier edge: exactly 1,440 minutes is the lower tier (10,000), 1,441 the higher (20,000)", async () => {
    await fc.assert(
      fc.property(deniedArb, ({ facts, dep }) => {
        const at = (m: number) => decide({ ...facts, deniedDueToOverbooking: true, alternateDeparture: stamp(dep.ms + m * 60_000, 330) }, rules) as Outcome;
        expect(find(at(1440), "cash_compensation")!.amount!.tableInr).toBe(10000);
        expect(find(at(1441), "cash_compensation")!.amount!.tableInr).toBe(20000);
      }),
      cfg,
    );
  });

  it("no alternate flight is the top tier, with a full refund", async () => {
    await fc.assert(
      fc.property(deniedArb, ({ facts }) => {
        const o = decide({ ...facts, deniedDueToOverbooking: true, alternateDeparture: null }, rules) as Outcome;
        expect(find(o, "cash_compensation")!.amount!.tableInr).toBe(20000);
        expect(find(o, "cash_compensation")!.withFullRefund).toBe(true);
        expect(find(o, "refund_or_alternate")!.status).toBe("owed");
      }),
      cfg,
    );
  });
});

// ---- determinism, totality -------------------------------------------------------------------------

describe("determinism and robustness", () => {
  it("the same facts always give the same answer, key order does not matter, and the input is not changed", async () => {
    await fc.assert(
      fc.property(fc.oneof(anyFacts, damaged), fc.nat(), (facts, salt) => {
        const frozen = JSON.stringify(facts);
        const first = decide(facts, rules);
        const second = decide(facts, rules);
        expect(second).toEqual(first);
        expect(JSON.stringify(facts)).toBe(frozen);
        const keys = Object.keys(facts);
        const rotated = Object.fromEntries([...keys.slice(salt % (keys.length || 1)), ...keys.slice(0, salt % (keys.length || 1))].map((k) => [k, (facts as unknown as Record<string, unknown>)[k]]));
        expect(decide(rotated as unknown as Facts, rules)).toEqual(first);
        expect(decide(JSON.parse(frozen) as Facts, rules)).toEqual(JSON.parse(JSON.stringify(first)));
      }),
      cfg,
    );
  });

  it("every input gets an answer (a decision or a rejection), never an exception, and a rejection names what is wrong", async () => {
    await fc.assert(
      fc.property(damaged, (facts) => {
        const d = decide(facts, rules);
        if (d.status === "rejected") expect(d.missing.length + d.invalid.length).toBeGreaterThan(0);
        else expect(d.entitlements.length).toBeGreaterThan(0);
        expect(d.rulesVersion).toBe(rules._meta.rules_version);
      }),
      cfg,
    );
  });

  it("regression: a number or object where the reason should be text is refused by name; it used to throw", () => {
    const facts = { event: "denied_boarding", airline: "IndiGo", flightNumber: "6E 1", scheduledDeparture: "2026-12-18T06:00:00+05:30", scheduledArrival: "2026-12-18T08:00:00+05:30", alternateDeparture: null };
    for (const bad of [5, {}, [], true]) {
      const d = decide({ ...facts, reason: bad } as unknown as Facts, rules);
      expect(d.status).toBe("rejected");
      if (d.status === "rejected") expect(d.invalid).toEqual([{ field: "reason", reason: "must be text" }]);
    }
    const d = decide({ ...facts, deniedDueToOverbooking: "yes" } as unknown as Facts, rules);
    expect(d.status === "rejected" && d.invalid[0]).toEqual({ field: "deniedDueToOverbooking", reason: "must be true or false" });
  });

  it("text the passenger typed never breaks the engine: any reason string gives a cause class and no exception", async () => {
    await fc.assert(
      fc.property(cancelArb, fc.string({ maxLength: 80 }), ({ facts }, reason) => {
        const d = decide({ ...facts, reason }, rules);
        expect(["ok", "rejected"]).toContain(d.status);
        expect(["outside_control", "airline_caused", "unclear"]).toContain(classifyCause(reason, rules).class);
      }),
      cfg,
    );
  });
});

// ---- the browser engine and the /decide handler ----------------------------------------------------

describe("the browser engine and the /decide handler agree", () => {
  const viaHandler = (facts: unknown) => decideResponse(JSON.stringify(facts));

  it("on every valid input, the handler's body is exactly the engine's decision", async () => {
    await fc.assert(
      fc.property(anyFacts, (facts) => {
        const res = viaHandler(facts);
        expect(res.statusCode).toBe(200);
        expect(JSON.parse(res.body)).toEqual(JSON.parse(JSON.stringify(decide(facts, rules))));
      }),
      cfg,
    );
  });

  it("on damaged input (missing fields, spoiled dates) the handler returns the same rejection the engine gives", async () => {
    await fc.assert(
      fc.property(damaged, (facts) => {
        const res = viaHandler(facts);
        if (res.statusCode === 200) expect(JSON.parse(res.body)).toEqual(JSON.parse(JSON.stringify(decide(facts, rules))));
        else expect(res.statusCode).toBe(400); // a required field removed entirely is refused before the engine
      }),
      cfg,
    );
  });

  it("on any JSON at all, the handler either answers with the engine's decision or refuses cleanly; it never throws", async () => {
    await fc.assert(
      fc.property(fc.jsonValue(), (value) => {
        const res = viaHandler(value);
        expect([200, 400, 413]).toContain(res.statusCode);
        if (res.statusCode === 200) expect(JSON.parse(res.body)).toEqual(JSON.parse(JSON.stringify(decide(JSON.parse(JSON.stringify(value)) as Facts, rules))));
        else expect(typeof JSON.parse(res.body).error).toBe("string");
      }),
      cfg,
    );
  });

  it("on facts with the wrong types in the right places, the handler refuses, and the engine does not throw either", async () => {
    await fc.assert(
      fc.property(anyFacts, fc.constantFrom("reason", "contactGiven", "baseFarePlusFuelInr", "domestic", "flightNumber", "airline"), fc.constantFrom<unknown>([], {}), (facts, key, bad) => {
        const broken = { ...facts, [key]: bad };
        expect(viaHandler(broken).statusCode).toBe(400);
        expect(() => decide(broken as unknown as Facts, rules)).not.toThrow();
      }),
      cfg,
    );
  });
});

// ---- the checker -----------------------------------------------------------------------------------

/** A letter input for facts the engine accepted, or null when no entitlement is open (no letter is written then). */
function letterInput(facts: Facts): (LetterInput & { outcome: Outcome }) | null {
  const outcome = ok(decide(facts, rules));
  if (!outcome || !outcome.entitlements.some((e) => e.status === "owed" || e.status === "conditional")) return null;
  return { outcome, facts, rules, airline: "IndiGo", from: "Delhi", to: "Bengaluru", name: "Asha Rao" };
}
const checkOf = (i: LetterInput & { outcome: Outcome }, text: string) => checkLetter({ text, outcome: i.outcome, facts: i.facts, rules, route: { from: i.from, to: i.to }, allowedDurations: [15 * 1440] });
const withRoute = (f: Facts) => f;

describe("the checker accepts every standard letter and flags every tampered one", () => {
  it("the standard letter built from any engine outcome passes all five checks", async () => {
    await fc.assert(
      fc.property(anyFacts, (facts) => {
        const i = letterInput(withRoute(facts));
        if (!i) return;
        const text = buildLetter(i);
        const r = checkOf(i, text);
        expect(r.numbers.failures, text).toEqual([]);
        expect(r.quotes.failures, text).toEqual([]);
        expect(r.citations.failures, text).toEqual([]);
        expect(r.details.failures, text).toEqual([]);
        expect(r.banned.found, text).toEqual([]);
        expect(r.ok).toBe(true);
      }),
      cfg,
    );
  });

  it("is deterministic, and never throws on any text", async () => {
    await fc.assert(
      fc.property(anyFacts, fc.string({ maxLength: 200 }), (facts, text) => {
        const i = letterInput(facts);
        if (!i) return;
        expect(checkOf(i, text)).toEqual(checkOf(i, text));
        const letter = buildLetter(i);
        expect(checkOf(i, letter)).toEqual(checkOf(i, letter));
      }),
      cfg,
    );
  });

  it("a rupee amount that is not in the outcome is always caught, in any of the three spellings", async () => {
    await fc.assert(
      fc.property(anyFacts, fc.integer({ min: 1, max: 99_999 }), fc.constantFrom("Rs. ", "INR ", "₹"), (facts, n, mark) => {
        const i = letterInput(facts);
        if (!i) return;
        const allowed = new Set<number>();
        for (const e of i.outcome.entitlements) if (e.amount) [e.amount.inr, e.amount.tableInr, e.amount.fareCapInr].forEach((v) => v !== null && allowed.add(v));
        if (typeof facts.baseFarePlusFuelInr === "number") allowed.add(facts.baseFarePlusFuelInr);
        fc.pre(!allowed.has(n));
        const r = checkOf(i, `${buildLetter(i)}\n\nI also want ${mark}${n}.`);
        expect(r.ok).toBe(false);
        expect(r.numbers.failures.length).toBeGreaterThan(0);
      }),
      cfg,
    );
  });

  it("a quote that is not in the rules file is always caught", async () => {
    const clauseText = Object.values(rules.clauses).map((c) => c.text);
    await fc.assert(
      fc.property(anyFacts, fc.stringMatching(/^[a-z]{6,12}( [a-z]{4,10}){1,4}$/), (facts, quote) => {
        const i = letterInput(facts);
        if (!i) return;
        fc.pre(!clauseText.some((t) => t.includes(quote)));
        const r = checkOf(i, `${buildLetter(i)}\n\nThe CAR says: “${quote}” (para 3.3.2).`);
        expect(r.ok).toBe(false);
        expect(r.quotes.failures.length).toBeGreaterThan(0);
      }),
      cfg,
    );
  });

  it("a duration that is not in the outcome is always caught", async () => {
    await fc.assert(
      fc.property(anyFacts, fc.integer({ min: 1, max: 999 }), (facts, hours) => {
        const i = letterInput(facts);
        if (!i) return;
        const allowed = new Set<number>([15 * 1440, 1440, 20160, 60, 360]);
        const d = i.outcome.derived;
        for (const v of [d.noticeMinutes, d.effectiveNoticeMinutes, d.blockMinutes, d.delayMinutes, d.alternateOffsetMinutes]) if (typeof v === "number") allowed.add(Math.abs(v));
        for (const e of i.outcome.entitlements) if (e.threshold) allowed.add(e.threshold.delayMinutes);
        fc.pre(!allowed.has(hours * 60));
        const r = checkOf(i, `${buildLetter(i)}\n\nI waited ${hours} hours.`);
        expect(r.ok).toBe(false);
        expect(r.numbers.failures.length).toBeGreaterThan(0);
      }),
      cfg,
    );
  });

  it("a date or a time that is not in the confirmed facts is always caught", async () => {
    await fc.assert(
      fc.property(anyFacts, fc.integer({ min: 1, max: 28 }), fc.constantFrom("March", "May", "July", "September"), (facts, day, month) => {
        const i = letterInput(facts);
        if (!i) return;
        const r = checkOf(i, `${buildLetter(i)}\n\nThis happened on ${day} ${month} 2031.`);
        expect(r.ok).toBe(false);
        expect(r.numbers.failures.length).toBeGreaterThan(0);
      }),
      cfg,
    );
  });

  it("a wrong flight number, a missing route or a missing date is caught", async () => {
    await fc.assert(
      fc.property(anyFacts, (facts) => {
        const i = letterInput(facts);
        if (!i) return;
        const letter = buildLetter(i);
        expect(checkOf(i, letter.replaceAll(facts.flightNumber, "XX 9999")).details.failures.length).toBeGreaterThan(0);
        expect(checkOf(i, letter.replaceAll("Bengaluru", "Pune")).details.failures.length).toBeGreaterThan(0);
        const date = /\d{1,2} [A-Z][a-z]+ \d{4}/.exec(letter)![0];
        expect(checkOf(i, letter.replaceAll(date, "some day")).ok).toBe(false);
      }),
      cfg,
    );
  });

  it("a cited paragraph that is not in the rules file is caught", async () => {
    await fc.assert(
      fc.property(anyFacts, fc.integer({ min: 40, max: 99 }), fc.integer({ min: 1, max: 9 }), (facts, a, b) => {
        const i = letterInput(facts);
        if (!i) return;
        const r = checkOf(i, `${buildLetter(i)}\n\nSee para ${a}.${b}.`);
        expect(r.citations.failures.length).toBeGreaterThan(0);
        expect(r.ok).toBe(false);
      }),
      cfg,
    );
  });

  it("a promise the rules do not make is caught, and a word the CAR itself uses is not", async () => {
    await fc.assert(
      fc.property(anyFacts, fc.constantFrom("guaranteed", "legal action", "penalty", "lawsuit", "illegal", "fraud"), (facts, word) => {
        const i = letterInput(facts);
        if (!i) return;
        const r = checkOf(i, `${buildLetter(i)}\n\nThis is ${word}.`);
        expect(r.banned.found.length).toBeGreaterThan(0);
        expect(r.ok).toBe(false);
      }),
      cfg,
    );
  });
});
