// Hindi on the departures tiles: one tile per word, so conjuncts (र्त in शर्त, द्द in रद्द) are never pulled
// apart; Latin letters, digits and ₹ keep one tile each. And the display-only line-break control.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { passTiles } from "../web/src/lib/boardLines";
import { summarize } from "../web/src/lib/departures";
import { flapAt, flipDuration, isWordUnit, units } from "../web/src/lib/flap";
import { keepTogether } from "../web/src/lib/format";
import { runSample, sampleList } from "../web/src/lib/samples";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

const today = { y: 2026, m: 12, d: 18 };
const NBSP = " ";

describe("units: what gets a tile", () => {
  it("a Devanagari word is one tile, with its conjunct inside it", () => {
    expect(units("शर्त पर")).toEqual(["शर्त", " ", "पर"]);
    expect(units("रद्द")).toEqual(["रद्द"]);
    expect(units("देय")).toEqual(["देय"]);
  });

  it("Latin, digits and the rupee sign keep one tile each", () => {
    expect(units("CANCELLED")).toHaveLength(9);
    expect(units("₹10,000 तक")).toEqual(["₹", "1", "0", ",", "0", "0", "0", " ", "तक"]);
    expect(units("UP TO ₹10,000")).toHaveLength(13);
  });

  it("joining the units gives the text back", () => {
    for (const t of ["शर्त पर", "रद्द", "₹10,000 तक", "6E 2134", "नकद नहीं", "बोर्डिंग से मना"]) expect(units(t).join("")).toBe(t);
  });

  it("no tile is a fragment of a conjunct: every Devanagari tile is a whole space-free word", () => {
    for (const t of Object.values(hi.board.status)) {
      const words = t.split(/\s+/);
      const dev = units(t.toLocaleUpperCase("en")).filter(isWordUnit);
      expect(dev).toEqual(words.filter((w) => /[ऀ-ॿ]/u.test(w)));
    }
  });

  it("a flip with word tiles swaps whole words and stays the same length", () => {
    const a = units("समय पर");
    const b = units("रद्द");
    for (let t = 0; t <= flipDuration(a, b); t += 40) expect(flapAt(a, b, t)).toHaveLength(Math.max(a.length, b.length));
  });
});

describe("the pass tiles, in Hindi, for every sample", () => {
  for (const smp of sampleList()) {
    it(`${smp.id}: each Devanagari tile is a whole word; the amount's digits stay one per tile`, () => {
      const run = runSample(smp, today);
      if (run.decision.status !== "ok") throw new Error("sample not ok");
      const { view } = summarize(run.form, run.decision, "hi", hi);
      const tiles = passTiles(view, hi);
      for (const line of tiles) {
        const us = units(line.toLocaleUpperCase("en"));
        expect(us.join("")).toBe(line);
        for (const u of us) {
          if (isWordUnit(u)) expect(u).not.toMatch(/\s/);
          else expect(Array.from(u).length, u).toBe(1);
        }
      }
    });
  }

  it("the board and flap components tile by units, not by single graphemes", () => {
    const board = readFileSync("web/src/ui/Board.tsx", "utf8");
    const flap = readFileSync("web/src/ui/Flap.tsx", "utf8");
    expect(board).toMatch(/units\(word\)/);
    expect(flap).toMatch(/units\(text\)/);
    expect(board).not.toMatch(/graphemes/);
    expect(flap).not.toMatch(/graphemes/);
  });
});

describe("Hindi word tiles are a little larger on a phone", () => {
  it("the board's and the flight row's word tiles grow at 480 px and below, and only the word tiles", () => {
    const board = readFileSync("web/src/ui/board.css", "utf8");
    const flap = readFileSync("web/src/ui/departures.css", "utf8");
    expect(board).toMatch(/@media \(max-width: 480px\) \{\s*\.board__tile--word \{\s*height: calc\(var\(--tile\) \* 2\);\s*font-size: calc\(var\(--tile\) \* 1\.35\);/);
    expect(flap).toMatch(/@media \(max-width: 480px\) \{\s*\.flap__tile--word \{\s*height: calc\(var\(--tile\) \* 2\.1\);\s*font-size: calc\(var\(--tile\) \* 1\.5\);/);
  });
});

describe("keepTogether: non-breaking spaces, display only", () => {
  it("keeps (CAR 1.4, 1.5) on one line", () => {
    const out = keepTogether("मिलना चाहिए, जब तक कारण असाधारण परिस्थितियों (CAR 1.4, 1.5) में से एक न हो");
    expect(out).toContain(`(CAR${NBSP}1.4,${NBSP}1.5)`);
    expect(out).not.toMatch(/\(CAR 1\.4/);
  });

  it("joins the last two words, so a word like हो is never alone on a line", () => {
    const out = keepTogether("मिलना चाहिए, जब तक कारण असाधारण परिस्थितियों में से एक न हो");
    expect(out.endsWith(`न${NBSP}हो`)).toBe(true);
    expect(out).not.toMatch(/ हो$/);
  });

  it("when the last two words are short, the word before joins them: एक न हो stays together", () => {
    const out = keepTogether("मिलना चाहिए, जब तक कारण असाधारण परिस्थितियों (CAR 1.4, 1.5) में से एक न हो");
    expect(out.endsWith(`एक${NBSP}न${NBSP}हो`)).toBe(true);
  });

  it("changes spaces only, and only to non-breaking ones", () => {
    for (const t of ["Owed unless the reason is one of the extraordinary circumstances (CAR 1.4, 1.5)", "With a full refund. Or another flight, if you accept one.", "नकद नहीं", "Yes"]) {
      expect(keepTogether(t).replaceAll(NBSP, " ")).toBe(t);
    }
  });

  it("leaves a two-word line alone, and a long parenthesis too", () => {
    expect(keepTogether("नकद नहीं")).toBe("नकद नहीं");
    const long = "start (" + "word ".repeat(12) + ") end of line";
    expect(keepTogether(long).slice(0, 50)).toContain("(word word");
  });

  it("every sample's pass condition, in both languages, ends with its last two words joined and keeps its clause citations whole", () => {
    for (const smp of sampleList()) {
      const run = runSample(smp, today);
      if (run.decision.status !== "ok") throw new Error("sample not ok");
      for (const [lang, s] of [["en", en], ["hi", hi]] as const) {
        const { view } = summarize(run.form, run.decision, lang, s);
        for (const text of [view.passCondition, view.passNote].filter((x): x is string => Boolean(x))) {
          const out = keepTogether(text);
          expect(out.replaceAll(NBSP, " ")).toBe(text);
          const words = text.split(" ");
          if (words.length > 2) expect(out.endsWith(`${NBSP}${words[words.length - 1]}`)).toBe(true);
          for (const m of text.matchAll(/\([^()]{1,28}\)/g)) expect(out).toContain(m[0].replaceAll(" ", NBSP));
        }
      }
    }
  });

  it("is applied on the pass and the result screen", () => {
    expect(readFileSync("web/src/ui/Pass.tsx", "utf8")).toMatch(/keepTogether\(view\.passCondition\)/);
    expect(readFileSync("web/src/screens/Result.tsx", "utf8")).toMatch(/keepTogether\(/);
  });
});
