import { describe, expect, it } from "vitest";
import { defaultRules } from "../rules";

const r = defaultRules;
const text = (id: string) => r.clauses[id]!.text;
const inc = (id: string, s: string) => expect(text(id), `${id} should contain "${s}"`).toContain(s);

describe("data/car-m-iv.json: clause records", () => {
  it("every clause has its paragraph, text, source URL and the checked date", () => {
    for (const [id, c] of Object.entries(r.clauses)) {
      expect(c.paragraph).toBe(id);
      expect(c.text.length, id).toBeGreaterThan(20);
      expect(c.source_url, id).toMatch(/^https:\/\/www\.dgca\.gov\.in\//);
      expect(c.checked_date, id).toBe("2026-12-19");
      expect(typeof c.verified, id).toBe("boolean");
    }
  });

  it("holds every paragraph that was asked for", () => {
    const wanted = [
      "1.4", "1.5", "3.2.1", "3.2.2", "3.3.1", "3.3.2", "3.3.3", "3.3.4",
      "3.4.1", "3.4.2", "3.4.3", "3.4.4", "3.7.1", "3.8.1", "3.9.1", "3.9.2", "3.9.3",
      "3.10.1", "3.10.2", "3.10.3", "3.10.4", "3.10.5", "3.10.6",
      // added 19 Dec 2026: scope (international, foreign carriers), definitions, and the paragraphs the app cites
      "1.1", "1.2", "1.7", "2.8", "2.9", "3.2.3", "3.3.5", "3.4.5", "3.5.1", "3.6.1", "3.8.2",
    ];
    expect(Object.keys(r.clauses).sort()).toEqual([...wanted].sort());
  });

  it("a clause is verified only by scripts/verify-clauses.mjs: all are, none is flagged, and the file says so", () => {
    for (const [id, c] of Object.entries(r.clauses)) {
      expect(c.verified, id).toBe(true);
      expect(c.needs_manual_check, id).toBeUndefined();
    }
    expect(r._meta.verified).toBe(true);
    expect(r._meta.rules_version).toBe("car-m-iv/rev4-2023-01-25/v1");
    expect(r._meta.checked_date).toBe("2026-12-19");
  });

  it("clause text has no leftover page furniture", () => {
    for (const [id, c] of Object.entries(r.clauses)) {
      expect(c.text, id).not.toMatch(/Rev\. 4, dated|CIVIL AVIATION REQUIREMENTS|AUGUST, 2010/);
    }
  });

  it("keeps the characters the PDF prints", () => {
    inc("3.4.1", "2 ½ hrs");
    inc("3.4.1", "departure. of:");
    inc("3.4.4", "extra ordinary");
    // the printed oddity is kept and noted, and no longer needs a manual check: verify-clauses found it in the PDF as printed
    expect(r.clauses["3.4.1"]!.extraction_notes!.join(" ")).toContain("stray full stop");
    expect(r.clauses["3.4.1"]!.needs_manual_check).toBeUndefined();
  });
});

describe("data/car-m-iv.json: every figure in the rules appears in the clause it cites", () => {
  const n = (v: number) => v.toLocaleString("en-US");

  it("cancellation cash tiers (3.3.2)", () => {
    for (const t of r.rules["cancel.cash"].tiers) inc("3.3.2", `INR ${n(t.amount_inr)}`);
    inc("3.3.2", "up to and including 01 hour");
    inc("3.3.2", "more than 01 hour and up to and including 02 hours");
    inc("3.3.2", "more than 02 hours");
    inc("3.3.2", "in addition to the full refund");
    expect(r.rules["cancel.cash"].tiers.map((t) => t.block_minutes_up_to_and_including ?? t.block_minutes_over)).toEqual([60, 120, 120]);
  });

  it("notice windows (3.3.1)", () => {
    const nr = r.rules["cancel.notice"];
    expect(nr.informed_at_least_minutes).toBe(14 * 24 * 60);
    expect(nr.informed_up_to_minutes).toBe(24 * 60);
    inc("3.3.1", "at least two weeks");
    inc("3.3.1", "less than two weeks before and up to 24 hours");
  });

  it("delay meals bands (3.4.1)", () => {
    const b = r.rules["delay.meals"].bands;
    expect(b.map((x) => x.delay_minutes_at_least)).toEqual([120, 180, 240]);
    inc("3.4.1", "2 hours or more");
    inc("3.4.1", "3 hours or more");
    inc("3.4.1", "4 hours or more");
    expect(b.map((x) => x.block_minutes_up_to_and_including ?? x.block_minutes_over)).toEqual([150, 300, 300]);
    inc("3.4.1", "up to 2 ½ hrs");
    inc("3.4.1", "up to 5 hours");
    inc("3.4.1", "checked in on time");
  });

  it("domestic 6 hour option (3.4.2)", () => {
    expect(r.rules["delay.alternate_or_refund"].delay_minutes_over).toBe(360);
    inc("3.4.2", "domestic flight");
    inc("3.4.2", "more than 6 hrs");
    inc("3.4.2", "within a period of 6 hours");
  });

  it("hotel thresholds (3.4.3)", () => {
    const h = r.rules["delay.hotel"];
    expect(h.delay_minutes_over).toBe(1440);
    expect(h.night_delay_minutes_over).toBe(360);
    expect(h.night_departure_window).toMatchObject({ from: "20:00", to: "03:00" });
    inc("3.4.3", "more than 24 hrs");
    inc("3.4.3", "more than 6 hrs");
    inc("3.4.3", "between 2000 and 0300 hrs");
    inc("3.8.1", "Hotel Accommodation when necessary");
  });

  it("denied boarding (3.2.2)", () => {
    expect(r.rules["denied.no_liability"].alternate_departs_within_minutes).toBe(60);
    inc("3.2.2", "within one hour");
    for (const t of r.rules["denied.tiers"].tiers) {
      inc("3.2.2", `${t.percent_of_fare_plus_fuel}%`);
      inc("3.2.2", `INR ${n(t.max_inr)}`);
    }
    inc("3.2.2", "within the 24 hours");
    inc("3.2.2", "more than 24 hours");
    inc("3.2.2", "refund of full value of ticket");
  });

  it("every clause a rule cites exists", () => {
    for (const [id, rule] of Object.entries(r.rules)) {
      if (id.startsWith("_") || typeof rule !== "object" || !rule) continue;
      for (const c of (rule as { clauses?: string[] }).clauses ?? []) expect(r.clauses[c], `${id} cites ${c}`).toBeDefined();
    }
  });
});

describe("data/car-m-iv.json: cause phrases", () => {
  it("every outside-control phrase rests on words that are in the clause it cites", () => {
    for (const e of r.cause_phrases.outside_control) {
      expect(e.clauses.length, e.phrase).toBeGreaterThan(0);
      const found = e.clauses.some((c) => text(c).toLowerCase().includes(e.basis.toLowerCase()));
      expect(found, `${e.phrase}: "${e.basis}" not in ${e.clauses.join(", ")}`).toBe(true);
      if (e.mapping === "quoted") expect(e.basis.toLowerCase()).toContain(e.phrase.toLowerCase().replace(/^government order$/, "government regulation or order"));
    }
  });

  it("the plain-language phrases are exactly weather and fog, for the owner to approve", () => {
    expect(r.cause_phrases.outside_control.filter((e) => e.mapping === "plain_language").map((e) => e.phrase)).toEqual(["weather", "fog"]);
  });

  it("no reason the CAR is silent on is in the outside-control list", () => {
    const outside = r.cause_phrases.outside_control.map((e) => e.phrase);
    for (const p of ["operational", "technical", "crew", "unrest", "curfew", "low visibility", "airport congestion", "security", "schedule change"]) {
      expect(outside, p).not.toContain(p);
    }
  });
});
