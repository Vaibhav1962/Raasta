import { describe, expect, it } from "vitest";
import { boardLines } from "../web/src/lib/boardLines";
import type { ResultView } from "../web/src/lib/describe";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

const view = (over: Partial<ResultView>): ResultView => ({
  tone: "owed",
  passStatus: "owed",
  passTitle: "Compensation",
  rows: [],
  changes: [],
  whyKinds: [],
  why: [],
  whyProofs: [],
  allClausesVerified: false,
  ...over,
});

describe("departures board lines", () => {
  it("puts the condition on the line above a conditional amount", () => {
    const lines = boardLines(view({ passAmount: "Up to ₹10,000", passConditionShort: ["If the reason is the airline’s"] }));
    expect(lines).toHaveLength(2);
    expect((lines[0] as { text: string }).text).toBe("If the reason is the airline’s");
    expect(lines[1]).toBe("Up to ₹10,000");
  });

  it("shows only the amount the view carries, and none when the view has none", () => {
    expect(boardLines(view({ passAmount: "₹5,000" }))).toEqual(["₹5,000"]);
    const none = boardLines(view({ tone: "none", passTitle: "Nothing is owed yet" }));
    expect(none).toEqual(["Nothing is owed yet"]);
    expect(none.join(" ")).not.toMatch(/₹/);
  });

  it("has a short board form, in both languages, for every condition the long text covers", () => {
    for (const lang of [en, hi]) {
      expect(Object.keys(lang.result.conditionsShort).sort()).toEqual(Object.keys(lang.result.conditions).sort());
    }
  });
});
