// The result screen's order: the pass, what to do now, the claim and reply cards, and only then the three
// reference sections, each closed behind a one-line header.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

const result = readFileSync("web/src/screens/Result.tsx", "utf8");
const at = (needle: string | RegExp) => {
  const i = typeof needle === "string" ? result.indexOf(needle) : result.search(needle);
  expect(i, String(needle)).toBeGreaterThan(-1);
  return i;
};

describe("result screen order", () => {
  it("is pass, Do this now, the claim and reply cards, What applies, Why, Evidence", () => {
    const order = [at('className="ticket"'), at('<section className="donow"'), at("<ClaimPreview />"), at('className="nextcards"'), at('<Fold id="applies"'), at('<Fold id="why"'), at('<Fold id="evidence"')];
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("the claim letter and Airline replied? cards are both there", () => {
    expect(result).toMatch(/navigate\("\/claim"\)/);
    expect(result).toMatch(/navigate\("\/reply"\)/);
  });

  it("What applies, Why and Evidence are folds, and a fold starts closed", () => {
    for (const id of ["applies", "why", "evidence"]) expect(result, id).toMatch(new RegExp(`<Fold id="${id}"`));
    const fold = readFileSync("web/src/ui/Fold.tsx", "utf8");
    expect(fold).toMatch(/<details className="fold"/);
    expect(fold).not.toMatch(/<details[^>]*\bopen\b/);
    expect(fold).toMatch(/<summary className="fold__head">\s*(<span className="fold__text">\s*)?<h2/);
  });

  it("each header is one short line in both languages", () => {
    for (const t of [en, hi]) for (const h of [t.result.rowsTitle, t.result.whyTitle, t.evidence.title]) {
      expect(h.length, h).toBeLessThan(40);
      expect(h).not.toMatch(/\n/);
    }
  });

  it("the amount chart sits with Why, not between the pass and the next step", () => {
    expect(at("<AmountChart")).toBeGreaterThan(at('<Fold id="why"'));
    expect(at("<AmountChart")).toBeLessThan(at('<Fold id="evidence"'));
  });
});
