import { describe, expect, it } from "vitest";
import { checkLetter, tracedSpans } from "../checker/check";
import { defaultRules, type Facts } from "../rules";
import { buildLetter, check, chooseLetter, letterSubject, mailtoHref, type LetterInput } from "../web/src/lib/letter";
import { cancellation, delay, deniedBoarding, run } from "./helpers";

const input = (facts: Facts, over: Partial<LetterInput> = {}): LetterInput => ({
  outcome: run(facts),
  facts,
  rules: defaultRules,
  airline: "IndiGo",
  from: "Delhi",
  to: "Bengaluru",
  name: "Priya S",
  ...over,
});

const sampleFacts = cancellation({ noticeMin: 200, blockMin: 170, reason: "operational reasons" });
const sample = input(sampleFacts);
const letter = buildLetter(sample);

const verdict = (text: string, i: LetterInput = sample) => check(i, text);
const tamper = (from: string, to: string) => {
  expect(letter, `the sample letter should contain "${from}"`).toContain(from);
  return verdict(letter.replace(from, to));
};

describe("the standard letter for the book's flight", () => {
  it("reads as a letter, in full", () => {
    expect(letter).toBe(
      [
        "Dear IndiGo team,",
        "Flight 6E 2134 from Delhi to Bengaluru on 18 December 2026 was cancelled. I was told at 02:40 on 18 December 2026, 3 hours 20 minutes before departure, and the reason given was “operational reasons”.",
        "Under DGCA CAR Section 3, Series M, Part IV, I request:\n- Either another flight that is acceptable to me, or a full refund and compensation of up to Rs. 10,000 (para 3.3.2), unless the reason is one of the extraordinary circumstances (paras 1.4 and 1.5).",
        "The CAR says: “INR 10,000 or booked one-way basic fare plus airline fuel charge, whichever is less for flights having a block time of more than 02 hours.” (para 3.3.2).",
        "Please also give me the reason in writing (para 3.10.3) and pay any compensation in cash or by bank transfer (para 3.7.1).",
        "Please reply within 15 days.",
        "Regards,\nPriya S",
        "Praapya checks Indian airline rules. It isn't legal advice.",
      ].join("\n\n"),
    );
  });

  it("passes every check", () => {
    const c = verdict(letter);
    expect(c.ok).toBe(true);
    expect(c.numbers.failures).toEqual([]);
    expect(c.quotes.failures).toEqual([]);
    expect(c.details.failures).toEqual([]);
    expect(c.banned.found).toEqual([]);
    expect(c.numbers.checked).toBeGreaterThanOrEqual(6); // amount, duration, dates, time, reply window
    expect(c.quotes.checked).toBe(1); // the clause; the airline's own words are not counted
    expect(c.citations.checked).toBeGreaterThanOrEqual(3);
    expect(c.citations.failures).toEqual([]);
  });

  it("states the amount only with its condition", () => {
    const line = letter.split("\n").find((l) => l.includes("Rs."))!;
    expect(line).toContain("up to Rs. 10,000");
    expect(line).toContain("unless the reason is one of the extraordinary circumstances");
  });
});

describe("the checker rejects what it should", () => {
  it("a changed rupee amount", () => {
    const c = tamper("Rs. 10,000", "Rs. 12,000");
    expect(c.ok).toBe(false);
    expect(c.numbers.failures).toEqual(["amount Rs. 12,000 is not in the engine's outcome"]);
  });

  it("an amount written another way", () => {
    expect(tamper("Rs. 10,000", "INR 15,000").ok).toBe(false);
    expect(tamper("Rs. 10,000", "₹15,000").ok).toBe(false);
  });

  it("a changed duration", () => {
    const c = tamper("3 hours 20 minutes", "3 hours 30 minutes");
    expect(c.ok).toBe(false);
    expect(c.numbers.failures[0]).toContain("3 hours 30 minutes");
  });

  it("a changed date or time", () => {
    expect(tamper("at 02:40 on 18 December 2026", "at 03:40 on 18 December 2026").ok).toBe(false);
    expect(tamper("at 02:40 on 18 December 2026", "at 02:40 on 19 December 2026").ok).toBe(false);
  });

  it("a quote that is not in the rules file, or not character for character", () => {
    const real = "INR 10,000 or booked one-way basic fare plus airline fuel charge, whichever is less for flights having a block time of more than 02 hours.";
    expect(tamper(real, real.replace("whichever is less", "whichever is more")).quotes.failures[0]).toContain("quote is not in the rules file");
    expect(tamper(real, real.toLowerCase()).ok).toBe(false);
    expect(tamper(real, real.replace("fuel charge", "fuel  charge")).ok).toBe(false);
    expect(tamper(real, `${real} Plus interest.`).ok).toBe(false);
  });

  it("a paragraph that does not exist", () => {
    const c = tamper("(para 3.3.2).", "(para 3.3.9).");
    expect(c.ok).toBe(false);
    expect(c.citations.failures).toContain("paragraph 3.3.9 is not in the rules file");
  });

  it("words that promise what the rules do not", () => {
    for (const w of ["guaranteed", "legal action", "penalty"]) {
      const c = verdict(letter.replace("Please reply within 15 days.", `This is ${w}. Please reply within 15 days.`));
      expect(c.banned.found, w).toContain(w);
      expect(c.ok).toBe(false);
    }
  });

  it("does not mistake 'issue' for 'sue'", () => {
    expect(verdict(letter.replace("Please reply", "This is an issue. Please reply")).banned.found).toEqual([]);
  });

  it("a different flight, route or date from the one confirmed", () => {
    expect(tamper("6E 2134", "6E 2135").details.failures).toContain("flight number 6E 2134 is missing");
    expect(tamper("from Delhi to Bengaluru", "from Mumbai to Bengaluru").details.failures).toContain("origin Delhi is missing");
    // "18 December 2026" is also the date the passenger was told, so move every mention.
    const moved = verdict(letter.replaceAll("18 December 2026", "19 December 2026"));
    expect(moved.details.failures).toContain("the flight date is missing");
    expect(moved.numbers.failures.some((f) => f.includes("19 December 2026"))).toBe(true);
  });

  it("a reply window the letter was not allowed to name", () => {
    expect(tamper("within 15 days", "within 20 days").ok).toBe(false);
  });

  it("the airline's own words must be the reason the passenger confirmed", () => {
    const c = tamper("“operational reasons”", "“a bird strike”");
    expect(c.ok).toBe(false);
    expect(c.quotes.failures[0]).toContain("a bird strike");
  });

  it("a letter with no checks to run is not a pass for the wrong letter", () => {
    const c = checkLetter({ text: "Hello.", outcome: sample.outcome, facts: sampleFacts, rules: defaultRules, route: { from: "Delhi", to: "Bengaluru" } });
    expect(c.ok).toBe(false);
    expect(c.details.failures.length).toBeGreaterThan(0);
  });
});

describe("percentages (denied boarding)", () => {
  const f = deniedBoarding({ altMin: 540, overbooked: true });
  const i = input(f);
  const l = buildLetter(i);

  it("the right percentage passes, a wrong one fails", () => {
    expect(l).toContain("200%");
    expect(check(i, l).ok).toBe(true);
    expect(check(i, l.replace("Please reply", "Please add 300% interest. Please reply")).numbers.failures[0]).toContain("300%");
    // Inside the quoted clause the same change is a quote failure, not a percentage failure.
    expect(check(i, l.replace("200%", "300%")).quotes.failures[0]).toContain("quote is not in the rules file");
  });
});

describe("every letter the standard template writes passes its own checker", () => {
  const scenarios: [string, Facts][] = [
    ["book flight", sampleFacts],
    ["with a fare", cancellation({ noticeMin: 200, blockMin: 170, reason: "operational reasons", fare: 6850 })],
    ["short flight", cancellation({ noticeMin: 200, blockMin: 55, reason: "operational reasons" })],
    ["no reason given", cancellation({ noticeMin: 240, blockMin: 170, reason: null })],
    ["weather", cancellation({ noticeMin: 120, blockMin: 170, reason: "due to dense fog at Delhi" })],
    ["told in time", cancellation({ noticeMin: 4320, blockMin: 170, reason: "operational reasons" })],
    ["no contact", cancellation({ noticeMin: 180, blockMin: 170, reason: "technical reasons", contact: false })],
    ["told after departure", { ...cancellation({ noticeMin: 0, blockMin: 140, dep: "2026-12-18T23:50:00+05:30", reason: "operational reasons" }), toldAt: "2026-12-19T00:20:00+05:30" }],
    ["delay, meals not yet", delay({ delayMin: 135, blockMin: 180, checkedIn: true })],
    ["delay, meals owed", delay({ delayMin: 135, blockMin: 130, checkedIn: true })],
    ["delay over six hours", delay({ delayMin: 420, blockMin: 170, domestic: true, checkedIn: true })],
    ["night delay with hotel", delay({ delayMin: 420, blockMin: 170, dep: "2026-12-18T23:30:00+05:30", reason: "technical snag", domestic: true, checkedIn: true })],
    ["delay past midnight", delay({ delayMin: 420, blockMin: 170, dep: "2026-12-18T23:30:00+05:30", reason: "technical snag", domestic: true })],
    ["fog delay", delay({ delayMin: 1500, blockMin: 170, reason: "fog", domestic: true })],
    ["denied, within an hour", deniedBoarding({ altMin: 40, overbooked: true })],
    ["denied, 9 hours", deniedBoarding({ altMin: 540, overbooked: true })],
    ["denied, 30 hours with a fare", deniedBoarding({ altMin: 1800, overbooked: true, fare: 4000 })],
    ["denied, no alternate", deniedBoarding({ altMin: null, overbooked: true })],
    ["denied, oversold not confirmed", deniedBoarding({ altMin: 540 })],
  ];

  for (const [name, facts] of scenarios) {
    it(name, () => {
      const i = input(facts);
      const text = buildLetter(i);
      const c = check(i, text);
      expect(c.numbers.failures, text).toEqual([]);
      expect(c.quotes.failures, text).toEqual([]);
      expect(c.citations.failures, text).toEqual([]);
      expect(c.details.failures, text).toEqual([]);
      expect(c.banned.found, text).toEqual([]);
      expect(c.ok).toBe(true);
      expect(text).not.toMatch(/\{\w+\}|undefined|\[object/);
    });
  }

  it("a weather cancellation letter asks for the refund and never mentions compensation or an amount", () => {
    const text = buildLetter(input(cancellation({ noticeMin: 120, blockMin: 170, reason: "due to dense fog at Delhi" })));
    expect(text).not.toMatch(/compensation|Rs\.|₹|INR/i);
    expect(text).toContain("Another flight, or a full refund, as acceptable to me (para 3.3.1).");
  });

  it("a conditional amount is never written without 'up to' or its condition", () => {
    for (const [, facts] of scenarios) {
      const i = input(facts);
      const o = i.outcome;
      const text = buildLetter(i);
      const cond = o.entitlements.some((e) => e.kind === "cash_compensation" && e.status === "conditional");
      if (!cond) continue;
      const line = text.split("\n").find((l) => l.startsWith("- ") && l.includes("Rs."))!;
      expect(line).toMatch(/unless the reason is one of the extraordinary circumstances|if my boarding was denied because the flight was oversold/);
    }
  });

  it("every cancellation letter is under 900 characters, so the email link does not break", () => {
    for (const [name, facts] of scenarios.filter(([, f]) => f.event === "cancellation")) {
      expect(buildLetter(input(facts)).length, name).toBeLessThan(900);
    }
  });

  it("no letter asks for meals at the airport; that is for the counter card", () => {
    for (const [, facts] of scenarios) expect(buildLetter(input(facts))).not.toMatch(/at the airport/);
  });
});

describe("a model-worded candidate is used only if it passes", () => {
  it("a candidate with a wrong amount is replaced by the standard letter", () => {
    const bad = letter.replace("Rs. 10,000", "Rs. 25,000");
    const chosen = chooseLetter(sample, bad);
    expect(chosen.usedStandard).toBe(true);
    expect(chosen.text).toBe(letter);
    expect(chosen.check.ok).toBe(true);
  });

  it("a candidate with an invented quote is replaced, every time", () => {
    for (const bad of [
      letter.replace("whichever is less", "whichever is greater"),
      letter.replace("“INR 10,000", "“The airline must pay INR 10,000"),
      `${letter}\n\nThe CAR also says: “Airlines must pay triple compensation.”`,
    ]) {
      const chosen = chooseLetter(sample, bad);
      expect(chosen.usedStandard).toBe(true);
      expect(chosen.text).toBe(letter);
    }
  });

  it("a candidate that passes every check is kept", () => {
    const good = letter.replace("Dear IndiGo team,", "Dear IndiGo customer care team,");
    const chosen = chooseLetter(sample, good);
    expect(chosen.usedStandard).toBe(false);
    expect(chosen.text).toBe(good);
  });

  it("with no candidate the standard letter is used and nothing is reported as replaced", () => {
    const chosen = chooseLetter(sample);
    expect(chosen.usedStandard).toBe(false);
    expect(chosen.text).toBe(letter);
  });
});

describe("the email link", () => {
  it("carries the letter with Rs. and CRLF line breaks, within the safe length", () => {
    const href = mailtoHref("care@example.invalid", letterSubject(sample), letter);
    expect(href.startsWith("mailto:care@example.invalid?subject=")).toBe(true);
    expect(decodeURIComponent(href.split("body=")[1]!)).toBe(letter.replace(/\n/g, "\r\n"));
    expect(href).toContain("Rs.%2010%2C000");
    expect(href).not.toContain("%E2%82%B9"); // no ₹ in the link
    expect(href.length).toBeLessThan(2400);
  });

  it("has no recipient when the address is not known", () => {
    expect(mailtoHref(null, "s", "b")).toBe("mailto:?subject=s&body=b");
  });

  it("the subject names the flight and date", () => {
    expect(letterSubject(sample)).toBe("Claim: flight 6E 2134, 18 December 2026");
  });
});

describe("what the claim screen underlines in green", () => {
  it("amounts, durations, dates, times, the quote and the paragraph numbers", () => {
    const traced = tracedSpans(letter).map((s) => letter.slice(s.start, s.end));
    for (const want of ["Rs. 10,000", "3 hours 20 minutes", "18 December 2026", "02:40", "15 days", "3.3.2"]) {
      expect(traced.some((t) => t.includes(want)), want).toBe(true);
    }
    expect(traced.some((t) => t.startsWith("“INR 10,000"))).toBe(true);
  });
});
