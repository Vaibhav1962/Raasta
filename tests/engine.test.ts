import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { classifyCause, decide, defaultRules } from "../rules";
import { at, cancellation, clauseIds, delay, deniedBoarding, find, run } from "./helpers";

describe("cause classification from the CAR's own words", () => {
  const cls = (r: string | null) => classifyCause(r, defaultRules);

  it("weather, fog and ATC are outside the airline's control", () => {
    for (const r of ["due to dense fog at Delhi", "bad weather", "FOG", "air traffic control restrictions", "ATC", "meteorological conditions", "natural disaster", "labour dispute"]) {
      expect(cls(r).class, r).toBe("outside_control");
    }
  });

  it("operational, technical and crew reasons are never decided from memory", () => {
    for (const r of ["operational reasons", "technical snag", "crew shortage", "aircraft not available", "schedule change", "commercial reasons"]) {
      expect(cls(r).class, r).toBe("unclear");
    }
  });

  it("anything the CAR does not clearly name is unclear, not no-compensation", () => {
    for (const r of ["low visibility", "unrest", "curfew", "bird strike", "something unexpected", "", null]) {
      expect(cls(r as string | null).class, String(r)).toBe("unclear");
    }
  });

  it("matches whole words only", () => {
    expect(cls("we had a late match").class).toBe("unclear"); // 'atc' inside 'match'
    expect(cls("riotous behaviour").class).toBe("unclear");
    expect(cls("foggy").class).toBe("unclear");
  });

  it("a mix of weather and an airline-side reason is unclear", () => {
    const c = cls("operational reasons due to fog");
    expect(c.class).toBe("unclear");
    expect(c.mixed).toBe(true);
  });

  it("low visibility with fog stays weather", () => {
    expect(cls("low visibility due to fog").class).toBe("outside_control");
  });

  it("no phrase is classed airline-caused from memory", () => {
    expect(defaultRules.cause_phrases.airline_caused).toEqual([]);
    for (const r of ["operational reasons", "crew unavailability", "technical reasons"]) {
      expect(cls(r).class).not.toBe("airline_caused");
    }
  });
});

describe("cancellation notice boundaries (3.3.1)", () => {
  const cash = (noticeMin: number) => find(run(cancellation({ noticeMin, blockMin: 170, reason: "operational reasons" })), "cash_compensation");

  it("exactly 24 hours counts as informed", () => expect(cash(1440).status).toBe("not_owed"));
  it("one minute under 24 hours is not informed", () => expect(cash(1439).status).toBe("conditional"));
  it("exactly two weeks is informed", () => expect(cash(20160).status).toBe("not_owed"));
  it("told at the minute of departure is not informed", () => expect(cash(0).status).toBe("conditional"));
  it("told after departure is clamped to zero notice and flagged", () => {
    const o = run(cancellation({ noticeMin: -45, blockMin: 170, reason: "operational reasons" }));
    expect(o.derived).toMatchObject({ noticeMinutes: -45, effectiveNoticeMinutes: 0, toldAfterDeparture: true });
  });
});

describe("cancellation cash rules", () => {
  it("weather never shows cash, for any block time, notice or contact answer", () => {
    for (const reason of ["fog", "dense fog at Delhi", "bad weather", "air traffic control", "meteorological conditions"]) {
      for (const blockMin of [30, 60, 61, 120, 121, 300]) {
        for (const noticeMin of [0, 10, 180, 1439]) {
          for (const contact of [true, false]) {
            const o = run(cancellation({ noticeMin, blockMin, reason, contact, fare: 9000 }));
            const cash = find(o, "cash_compensation");
            expect(cash.status, `${reason}/${blockMin}/${noticeMin}`).toBe("not_owed");
            expect(cash.amount).toBeUndefined();
          }
        }
      }
    }
  });

  it("weather still leaves the refund or another flight", () => {
    expect(find(run(cancellation({ noticeMin: 60, blockMin: 90, reason: "fog" })), "refund_or_alternate").status).toBe("owed");
  });

  it("weather and no contact details give both reasons", () => {
    const cash = find(run(cancellation({ noticeMin: 60, blockMin: 90, reason: "fog", contact: false })), "cash_compensation");
    expect(cash.reasons).toEqual(["cause_outside_airline_control", "no_contact_information"]);
    expect(clauseIds(cash)).toEqual(["3.3.4", "1.5", "3.3.3"]);
  });

  it("block time tier edges: 60, 61, 120, 121 minutes", () => {
    const tier = (blockMin: number) => find(run(cancellation({ noticeMin: 60, blockMin })), "cash_compensation").tierId;
    expect(tier(60)).toBe("3.3.2(a)");
    expect(tier(61)).toBe("3.3.2(b)");
    expect(tier(120)).toBe("3.3.2(b)");
    expect(tier(121)).toBe("3.3.2(c)");
  });

  it("a fare above the table amount leaves the table amount exact", () => {
    const cash = find(run(cancellation({ noticeMin: 60, blockMin: 170, fare: 12000 })), "cash_compensation");
    expect(cash.amount).toMatchObject({ inr: 10000, upTo: false, fareCapInr: 12000 });
  });
});

describe("delays (3.4)", () => {
  it("meals bands: 2 h up to 2.5 h block, 3 h up to 5 h, 4 h after", () => {
    const th = (blockMin: number) => find(run(delay({ delayMin: 10, blockMin })), "meals").threshold?.delayMinutes;
    expect(th(150)).toBe(120);
    expect(th(151)).toBe(180);
    expect(th(300)).toBe(180);
    expect(th(301)).toBe(240);
  });

  it("meals unlock at exactly the threshold", () => {
    expect(find(run(delay({ delayMin: 119, blockMin: 100, checkedIn: true })), "meals").status).toBe("not_yet");
    expect(find(run(delay({ delayMin: 120, blockMin: 100, checkedIn: true })), "meals").status).toBe("conditional");
  });

  it("a weather delay excuses meals and hotel but not the refund option (3.4.4 covers only para 3.8)", () => {
    const o = run(delay({ delayMin: 30 * 60, blockMin: 170, reason: "dense fog", domestic: true, checkedIn: true }));
    expect(find(o, "meals")).toMatchObject({ status: "not_owed", ruleId: "delay.excused" });
    expect(clauseIds(find(o, "meals"))).toEqual(["3.4.4", "1.5"]);
    expect(find(o, "hotel").status).toBe("not_owed");
    expect(find(o, "refund_or_alternate").status).toBe("owed");
  });

  it("an airline-caused delay with everything confirmed has meals plainly owed", () => {
    // Only reachable once the owner adds an airline-caused phrase; simulate with a copy of the rules.
    const rules = structuredClone(defaultRules);
    rules.cause_phrases.airline_caused.push({ phrase: "test phrase", clauses: [], basis: "", mapping: "quoted" });
    const d = decide(delay({ delayMin: 150, blockMin: 100, reason: "test phrase", checkedIn: true }), rules);
    expect(d.status === "ok" && find(d, "meals").status).toBe("owed");
  });

  it("not checked in on time: no meals (3.4.1)", () => {
    const meals = find(run(delay({ delayMin: 200, blockMin: 100, checkedIn: false })), "meals");
    expect(meals).toMatchObject({ status: "not_owed", reasons: ["not_checked_in_on_time"] });
  });

  it("checked-in is an open condition until the passenger says", () => {
    expect(find(run(delay({ delayMin: 200, blockMin: 100 })), "meals").conditions).toContain("checked_in_on_time");
  });

  it("hotel after 24 h: exactly 24 h is not yet, one minute over unlocks", () => {
    expect(find(run(delay({ delayMin: 1440, blockMin: 100, domestic: true })), "hotel").status).toBe("not_yet");
    expect(find(run(delay({ delayMin: 1441, blockMin: 100, domestic: true })), "hotel").status).toBe("conditional");
  });

  it("hotel after 6 h for a departure between 20:00 and 03:00, both ends included", () => {
    const hotel = (hhmm: string, d = 361) =>
      find(run(delay({ delayMin: d, blockMin: 100, domestic: true, dep: `2026-12-18T${hhmm}:00+05:30` })), "hotel").status;
    expect(hotel("20:00")).toBe("conditional");
    expect(hotel("03:00")).toBe("conditional");
    expect(hotel("19:59")).toBe("not_yet");
    expect(hotel("03:01")).toBe("not_yet");
    expect(hotel("23:30", 360)).toBe("not_yet"); // exactly 6 h is not "more than 6 hrs"
  });

  it("over 6 hours on a domestic flight asks whether it is domestic when unknown", () => {
    const d = decide(delay({ delayMin: 400, blockMin: 100 }), defaultRules);
    expect(d).toMatchObject({ status: "rejected", missing: ["domestic"] });
  });

  it("a non-domestic delay over 6 hours is not owed the 3.4.2 option", () => {
    const alt = find(run(delay({ delayMin: 400, blockMin: 100, domestic: false })), "refund_or_alternate");
    expect(alt).toMatchObject({ status: "not_owed", reasons: ["not_a_domestic_flight"] });
  });
});

describe("denied boarding (3.2.2)", () => {
  it("exactly one hour later: no compensation; one minute over: compensation", () => {
    expect(find(run(deniedBoarding({ altMin: 60, overbooked: true })), "cash_compensation").status).toBe("not_owed");
    expect(find(run(deniedBoarding({ altMin: 61, overbooked: true })), "cash_compensation").status).toBe("owed");
  });

  it("exactly 24 hours later is the 200% tier; one minute over is the 400% tier", () => {
    expect(find(run(deniedBoarding({ altMin: 1440, overbooked: true })), "cash_compensation").tierId).toBe("3.2.2(a)");
    expect(find(run(deniedBoarding({ altMin: 1441, overbooked: true })), "cash_compensation").tierId).toBe("3.2.2(b)");
  });

  it("with a fare, the amount is 200% of it up to 10,000", () => {
    expect(find(run(deniedBoarding({ altMin: 300, fare: 4000, overbooked: true })), "cash_compensation").amount).toMatchObject({ inr: 8000, upTo: false });
    expect(find(run(deniedBoarding({ altMin: 300, fare: 6000, overbooked: true })), "cash_compensation").amount).toMatchObject({ inr: 10000, upTo: false });
  });

  it("with a fare, the amount after 24 hours is 400% of it up to 20,000", () => {
    expect(find(run(deniedBoarding({ altMin: 2000, fare: 4000, overbooked: true })), "cash_compensation").amount).toMatchObject({ inr: 16000, upTo: false });
  });

  it("no alternate flight taken: full refund plus 400% up to 20,000", () => {
    const o = run(deniedBoarding({ altMin: null, overbooked: true }));
    expect(find(o, "refund_or_alternate").status).toBe("owed");
    const cash = find(o, "cash_compensation");
    expect(cash).toMatchObject({ tierId: "3.2.2(c)", withFullRefund: true });
    expect(cash.amount).toMatchObject({ inr: 20000, upTo: true });
  });

  it("overbooking not confirmed leaves it conditional; denied for another reason is not covered", () => {
    expect(find(run(deniedBoarding({ altMin: 300 })), "cash_compensation")).toMatchObject({ status: "conditional", conditions: ["denied_due_to_overbooking"] });
    expect(find(run(deniedBoarding({ altMin: 300, overbooked: false })), "cash_compensation")).toMatchObject({
      status: "not_owed",
      reasons: ["not_denied_due_to_overbooking"],
    });
  });
});

describe("rejections ask for fields by name", () => {
  const reject = (f: object) => decide(f as never, defaultRules);
  const good = cancellation({ noticeMin: 200, blockMin: 170, reason: "operational reasons" });

  it("missing toldAt, contactGiven, airline, flightNumber, scheduledArrival", () => {
    for (const k of ["toldAt", "contactGiven", "airline", "flightNumber", "scheduledArrival"] as const) {
      const f = { ...good };
      delete f[k];
      expect(reject(f), k).toMatchObject({ status: "rejected", missing: [k] });
    }
  });

  it("a blank string counts as missing", () => {
    expect(reject({ ...good, airline: "  " })).toMatchObject({ status: "rejected", missing: ["airline"] });
  });

  it("a time with no offset is invalid, not guessed", () => {
    expect(reject({ ...good, scheduledDeparture: "2026-12-18T06:00:00" })).toMatchObject({
      status: "rejected",
      invalid: [{ field: "scheduledDeparture" }],
    });
  });

  it("an impossible date is invalid", () => {
    expect(reject({ ...good, toldAt: "2026-02-30T01:00:00+05:30" })).toMatchObject({ status: "rejected", invalid: [{ field: "toldAt" }] });
  });

  it("arrival must be after departure", () => {
    expect(reject({ ...good, scheduledArrival: at(good.scheduledDeparture!, -5) })).toMatchObject({ invalid: [{ field: "scheduledArrival" }] });
  });

  it("a delay needs a departure later than scheduled", () => {
    expect(reject(delay({ delayMin: 0, blockMin: 100 }))).toMatchObject({ invalid: [{ field: "delayedDeparture" }] });
  });

  it("a bad fare is invalid", () => {
    expect(reject({ ...good, baseFarePlusFuelInr: -5 })).toMatchObject({ invalid: [{ field: "baseFarePlusFuelInr" }] });
  });

  it("an unknown event is invalid and a missing event is missing", () => {
    expect(reject({ ...good, event: "strike" })).toMatchObject({ invalid: [{ field: "event" }] });
    expect(reject({ ...good, event: undefined })).toMatchObject({ missing: ["event"] });
  });

  it("a denied-boarding case must say whether an alternate was taken", () => {
    const f = deniedBoarding({ altMin: 30 });
    delete f.alternateDeparture;
    expect(reject(f)).toMatchObject({ missing: ["alternateDeparture"] });
  });

  it("a denied-boarding case does not need an arrival time", () => {
    expect(decide(deniedBoarding({ altMin: 300, overbooked: true }), defaultRules).status).toBe("ok");
  });
});

describe("what every entitlement carries", () => {
  const outcomes = [
    run(cancellation({ noticeMin: 200, blockMin: 170, reason: "operational reasons" })),
    run(cancellation({ noticeMin: 60, blockMin: 170, reason: "fog", contact: false })),
    run(delay({ delayMin: 1500, blockMin: 170, reason: "technical snag", domestic: true, dep: "2026-12-18T22:00:00+05:30" })),
    run(deniedBoarding({ altMin: null })),
  ];

  it("has a rule id in the rules file, clause text copied from it, a source URL and the facts", () => {
    for (const o of outcomes) {
      expect(o.rulesVersion).toBe(defaultRules._meta.rules_version);
      for (const e of o.entitlements) {
        expect(Object.keys(defaultRules.rules), e.ruleId).toContain(e.ruleId);
        expect(e.clauses.length, e.ruleId).toBeGreaterThan(0);
        expect(Object.keys(e.facts).length).toBeGreaterThan(0);
        for (const c of e.clauses) {
          expect(c.text).toBe(defaultRules.clauses[c.id]!.text);
          expect(c.sourceUrl).toMatch(/^https:\/\/www\.dgca\.gov\.in\//);
          expect(c.checkedDate).toBe("2026-12-19");
          expect(c.verified).toBe(defaultRules.clauses[c.id]!.verified);
        }
      }
    }
  });

  it("only cash entitlements have an amount", () => {
    for (const o of outcomes) for (const e of o.entitlements) expect(e.amount !== undefined).toBe(e.kind === "cash_compensation" && ["owed", "conditional"].includes(e.status));
  });

  it("is deterministic", () => {
    const f = cancellation({ noticeMin: 200, blockMin: 170, reason: "operational reasons" });
    expect(JSON.stringify(run(f))).toBe(JSON.stringify(run(f)));
  });
});

describe("the engine stays pure", () => {
  it("rules/ imports nothing from AWS, adapters, services or the web app", () => {
    const dir = join(__dirname, "..", "rules");
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".ts"))) {
      const src = readFileSync(join(dir, f), "utf8");
      for (const m of src.matchAll(/from\s+["']([^"']+)["']/g)) {
        const spec = m[1]!;
        expect(spec, `${f} imports ${spec}`).toMatch(/^(\.\/|\.\.\/data\/)/);
      }
    }
  });
});
