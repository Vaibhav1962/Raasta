import { describe, expect, it } from "vitest";
import { defaultRules } from "../rules";
import { describeOutcome } from "../web/src/lib/describe";
import { addMinutesLocal, evaluate } from "../web/src/lib/form";
import { laterEntitlements } from "../web/src/lib/later";
import { runSample, sampleList } from "../web/src/lib/samples";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

const today = { y: 2026, m: 12, d: 17 };
const sample = (id: string) => {
  const r = runSample(sampleList().find((s) => s.id === id)!, today);
  if (r.decision.status !== "ok") throw new Error("rejected");
  return { form: r.form, o: r.decision };
};
const view = (id: string, lang: "en" | "hi" = "en") => {
  const { form, o } = sample(id);
  return describeOutcome(o, lang, lang === "en" ? en : hi, defaultRules, laterEntitlements(form, o));
};

describe("what would change this", () => {
  it("is the engine's own answer for the same facts and a delay just past each threshold", () => {
    const { form, o } = sample("short-reschedule");
    const later = laterEntitlements(form, o);
    for (const e of o.entitlements) {
      const t = e.threshold!;
      const mins = t.delayMinutes + (t.inclusive ? 0 : 1);
      const d = evaluate({ ...form, delayed: addMinutesLocal(form.dep, mins) }).decision;
      if (d.status !== "ok") throw new Error("rejected");
      expect(later.get(e.kind)?.status, e.kind).toBe(d.entitlements.find((x) => x.kind === e.kind)!.status);
    }
  });

  it("the delay limits are the rules file's own: the meals limit is inclusive, the others are 'more than'", () => {
    const v = view("short-reschedule");
    expect(v.changes.map((c) => c.when)).toEqual(["If the delay reaches 3 hours", "If the delay is more than 6 hours", "If the delay is more than 24 hours"]);
    const meals = defaultRules.rules["delay.alternate_or_refund"] as unknown as { alternate_within_minutes: number };
    expect(meals.alternate_within_minutes).toBeGreaterThan(0);
  });

  it("for the 20-minute reschedule: meals and hotel would become conditional on the cause, the refund owed", () => {
    const v = view("short-reschedule");
    expect(v.changes.map((c) => c.statusLine)).toEqual([expect.stringMatching(/^Owed unless/), "Yours to claim", expect.stringMatching(/^Owed unless/)]);
  });

  it("for the 4 h 30 fog delay: another flight or refund would be owed past 6 hours, but a hotel would still not be owed", () => {
    const v = view("fog-delay");
    expect(v.changes.map((c) => [c.when, c.statusLine])).toEqual([
      ["If the delay is more than 6 hours", "Yours to claim"],
      ["If the delay is more than 24 hours", "Not owed: the cause is outside the airline’s control"],
    ]);
  });

  it("the hotel row for the fog delay no longer says it 'unlocks': it says it would not be owed", () => {
    const v = view("fog-delay");
    const hotel = v.rows.find((r) => r.kind === "hotel")!;
    expect(hotel.status).toBe("not_owed");
    expect(hotel.statusLine).toBe("Not owed, even once the delay is more than 24 hours: the cause is outside the airline’s control");
    expect(hotel.statusLine).not.toMatch(/unlock/i);
    expect(hotel.cite).toContain("1.5");
    // the refund row still says it is not yet, because after 6 hours it is owed
    expect(v.rows.find((r) => r.kind === "refund_or_alternate")!.statusLine).toMatch(/^Not yet\. Unlocks once/);
  });

  it("names the three reasons nothing is owed for the fog delay, each from the engine", () => {
    const v = view("fog-delay");
    expect(v.rows.map((r) => r.status)).toEqual(["not_owed", "not_yet", "not_owed"]);
    expect(v.rows[0]!.statusLine).toBe("Not owed: the cause is outside the airline’s control");
  });

  it("without the later outcomes the view is what it was: rows unchanged and no change items", () => {
    const { o } = sample("fog-delay");
    const v = describeOutcome(o, "en", en, defaultRules);
    expect(v.changes).toEqual([]);
    expect(v.rows.find((r) => r.kind === "hotel")!.statusLine).toMatch(/^Not yet\. Unlocks/);
  });

  it("is empty for a cancellation, which has no delay threshold", () => {
    const { form, o } = sample("indigo-cancel");
    expect(laterEntitlements(form, o).size).toBe(0);
  });

  it("every item carries a clause line, and the strings hold no numbers (those come from the rules file)", () => {
    for (const id of ["short-reschedule", "fog-delay"]) for (const c of view(id).changes) expect(c.cite).toMatch(/^CAR \d/);
    for (const t of [en, hi]) expect(JSON.stringify(t.result.changes) + JSON.stringify(t.result.nothing)).not.toMatch(/\d/);
  });

  it("is in Hindi too, with the same limits", () => {
    const v = view("fog-delay", "hi");
    expect(v.changes).toHaveLength(2);
    expect(v.rows.find((r) => r.kind === "hotel")!.statusLine).toMatch(/^नहीं मिलेगा, देरी/);
  });
});
