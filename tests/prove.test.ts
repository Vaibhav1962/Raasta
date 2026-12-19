import { describe, expect, it } from "vitest";
import { defaultRules, type Facts } from "../rules";
import { describeOutcome } from "../web/src/lib/describe";
import { markPieces, missingMarks, renderProof } from "../web/src/lib/prove";
import { passengerState, replayDays } from "../web/src/lib/replay";
import { runSample, sampleList } from "../web/src/lib/samples";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";
import { cancellation, delay, deniedBoarding, run } from "./helpers";

const night = "2026-12-18T23:30:00+05:30";
const facts: [string, Facts][] = [
  ["book flight", cancellation({ noticeMin: 200, blockMin: 170, reason: "operational reasons" })],
  ["with a fare", cancellation({ noticeMin: 200, blockMin: 170, reason: "operational reasons", fare: 6850 })],
  ["short flight", cancellation({ noticeMin: 200, blockMin: 55, reason: "operational reasons" })],
  ["1h35 flight, crew", cancellation({ noticeMin: 300, blockMin: 95, reason: "crew unavailability" })],
  ["no reason", cancellation({ noticeMin: 240, blockMin: 170, reason: null })],
  ["fog", cancellation({ noticeMin: 120, blockMin: 170, reason: "due to dense fog at Delhi" })],
  ["air traffic control", cancellation({ noticeMin: 120, blockMin: 170, reason: "air traffic control restrictions" })],
  ["told in time", cancellation({ noticeMin: 4320, blockMin: 170, reason: "operational reasons" })],
  ["no contact", cancellation({ noticeMin: 180, blockMin: 170, reason: "technical reasons", contact: false })],
  ["fog and no contact", cancellation({ noticeMin: 60, blockMin: 90, reason: "fog", contact: false })],
  ["told after departure", { ...cancellation({ noticeMin: 0, blockMin: 140, dep: "2026-12-18T23:50:00+05:30", reason: "operational reasons" }), toldAt: "2026-12-19T00:20:00+05:30" }],
  ["delay below meals limit", delay({ delayMin: 135, blockMin: 180, checkedIn: true })],
  ["delay meals owed", delay({ delayMin: 135, blockMin: 130, checkedIn: true })],
  ["delay not checked in", delay({ delayMin: 200, blockMin: 100, checkedIn: false })],
  ["delay over 6 hours", delay({ delayMin: 420, blockMin: 170, domestic: true, checkedIn: true })],
  ["delay over 6 hours, not domestic", delay({ delayMin: 420, blockMin: 170, domestic: false, checkedIn: true })],
  ["night delay, hotel", delay({ delayMin: 420, blockMin: 170, dep: night, reason: "technical snag", domestic: true, checkedIn: true })],
  ["fog delay", delay({ delayMin: 1500, blockMin: 170, reason: "fog", domestic: true })],
  ["short reschedule", delay({ delayMin: 20, blockMin: 170, reason: null, checkedIn: true })],
  ["denied, within an hour", deniedBoarding({ altMin: 40, overbooked: true })],
  ["denied, 9 hours", deniedBoarding({ altMin: 540, overbooked: true })],
  ["denied, 30 hours, fare", deniedBoarding({ altMin: 1800, overbooked: true, fare: 4000 })],
  ["denied, no alternate", deniedBoarding({ altMin: null, overbooked: true })],
  ["denied, oversold unknown", deniedBoarding({ altMin: 540 })],
  ["denied, not oversold", deniedBoarding({ altMin: 540, overbooked: false })],
];
for (const day of replayDays()) for (const p of day.passengers) {
  const st = passengerState(day, p);
  if (st.decision.status === "ok") facts.push([`replay ${p.id}`, st.facts]);
}
for (const s of sampleList()) {
  const r = runSample(s, { y: 2026, m: 12, d: 17 });
  if (r.decision.status === "ok") facts.push([`sample ${s.id}`, r.facts]);
}

describe("tap-to-prove: every line opens the clause behind it", () => {
  for (const [name, f] of facts) {
    it(name, () => {
      const o = run(f);
      for (const [s, lang] of [[en, "en"], [hi, "hi"]] as const) {
        const v = describeOutcome(o, lang, s, defaultRules);
        expect(v.whyProofs, `${name}: one proof per why line`).toHaveLength(v.why.length);
        expect(v.rows.length).toBeGreaterThan(0);
        const proofs = [...v.rows.map((r) => ({ label: `row ${r.title}`, p: r.proof })), ...v.whyProofs.map((p, i) => ({ label: `why ${v.why[i]}`, p }))];
        for (const { label, p } of proofs) {
          expect(p.clauseIds.length, label).toBeGreaterThan(0);
          for (const id of p.clauseIds) expect(defaultRules.clauses[id], `${label}: clause ${id}`).toBeDefined();
          expect(p.marks.length, `${label}: something is underlined`).toBeGreaterThan(0);
          expect(JSON.stringify(missingMarks(p, defaultRules)), `${label}: every underlined phrase occurs in a cited clause (cites ${p.clauseIds.join(",")})`).toBe("[]");
          for (const c of renderProof(p, defaultRules)) {
            // The text on screen is the rules file's text, character for character.
            expect(c.pieces.map((x) => x.text).join(""), `${label}: clause ${c.id}`).toBe(defaultRules.clauses[c.id]!.text);
          }
          const underlined = renderProof(p, defaultRules).flatMap((c) => c.pieces.filter((x) => x.marked));
          expect(underlined.length, `${label}: at least one underlined passage is shown`).toBeGreaterThan(0);
        }
      }
    });
  }

  it("a row's proof cites exactly the clauses the engine cites for it", () => {
    const o = run(facts[0]![1]);
    const v = describeOutcome(o, "en", en, defaultRules);
    o.entitlements.forEach((e, i) => expect(v.rows[i]!.proof.clauseIds).toEqual(e.clauses.map((c) => c.id)));
  });

  it("the conditional cash row underlines its tier line and the extraordinary-circumstances test", () => {
    const o = run(facts[0]![1]);
    const row = describeOutcome(o, "en", en, defaultRules).rows.find((r) => r.kind === "cash_compensation")!;
    const underlined = renderProof(row.proof, defaultRules).flatMap((c) => c.pieces.filter((p) => p.marked).map((p) => p.text));
    expect(underlined).toContain("INR 10,000 or booked one-way basic fare plus airline fuel charge, whichever is less for flights having a block time of more than 02 hours.");
    expect(underlined.some((t) => /extraordinary circumstance\(s\) beyond the control of the airline/i.test(t))).toBe(true);
  });

  it("the fog line underlines the CAR's own words for weather", () => {
    const o = run(facts.find(([n]) => n === "fog")![1]);
    const v = describeOutcome(o, "en", en, defaultRules);
    const i = v.why.findIndex((w) => w.includes("beyond the airline"));
    const underlined = renderProof(v.whyProofs[i]!, defaultRules).flatMap((c) => c.pieces.filter((p) => p.marked).map((p) => p.text.toLowerCase()));
    expect(underlined).toContain("meteorological conditions");
    expect(underlined.some((t) => t.startsWith("no such compensation shall be payable"))).toBe(true);
  });

  it("a changed rules file changes what is shown, with no code change", () => {
    const rules = structuredClone(defaultRules);
    rules.clauses["3.3.4"]!.text = "No such compensation shall be payable to any of the affected passengers in case the cancellations occur due to extraordinary circumstances. REVISED.";
    const o = run(facts.find(([n]) => n === "fog")![1]);
    const v = describeOutcome(o, "en", en, rules);
    const i = v.why.findIndex((w) => w.includes("beyond the airline"));
    const shown = renderProof(v.whyProofs[i]!, rules).find((c) => c.id === "3.3.4")!.pieces.map((p) => p.text).join("");
    expect(shown).toContain("REVISED.");
  });
});

describe("marking words in a clause", () => {
  it("marks every occurrence, case-insensitively, and the pieces add back up", () => {
    const text = "Air Traffic Control and air traffic management";
    const pieces = markPieces(text, ["air traffic"]);
    expect(pieces.filter((p) => p.marked).map((p) => p.text)).toEqual(["Air Traffic", "air traffic"]);
    expect(pieces.map((p) => p.text).join("")).toBe(text);
  });

  it("merges overlapping marks into one underline", () => {
    expect(markPieces("abcdef", ["abcd", "cdef"]).filter((p) => p.marked).map((p) => p.text)).toEqual(["abcdef"]);
  });

  it("no marks leaves the text alone; a mark that is absent is reported, not invented", () => {
    expect(markPieces("hello", []).every((p) => !p.marked)).toBe(true);
    expect(missingMarks({ clauseIds: ["3.3.4"], marks: ["this phrase is not in the clause"] }, defaultRules)).toEqual(["this phrase is not in the clause"]);
  });

  it("shows the clause's source, check date and verification state with it", () => {
    const [c] = renderProof({ clauseIds: ["3.4.1"], marks: ["checked in on time"] }, defaultRules);
    expect(c).toMatchObject({ id: "3.4.1", section: "3.4 Delays in Flight", checkedDate: "2026-12-19" });
    expect(c!.needsManualCheck).toBeFalsy();
    expect(c!.sourceUrl).toMatch(/^https:\/\/www\.dgca\.gov\.in\//);
  });
});
