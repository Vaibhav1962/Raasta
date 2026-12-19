// The result screen's order: the pass, the two tiers (Certain, Possible) with the fare box, the either/or block and the
// airport steps beside them, the letter (on a sample) and the claim and reply cards, and one closed Details fold at the bottom.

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
  it("is pass, Certain, Possible with the fare box, either/or, airport steps, the letter preview, the cards, Details", () => {
    const order = [at('className="ticket"'), at('className="tier tier--certain"'), at('className="tier tier--possible"'), at('className="farebox"'), at('className="either"'), at('<section className="donow"'), at("<ClaimPreview />"), at('className="nextcards"'), at('<Fold id="details"')];
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("the claim letter and Airline replied? cards are both there", () => {
    expect(result).toMatch(/navigate\("\/claim"\)/);
    expect(result).toMatch(/navigate\("\/reply"\)/);
  });

  it("Details is the only fold, it starts closed, and the tier bars, the labels legend and the developer wording are gone", () => {
    expect(result.match(/<Fold /g)).toHaveLength(1);
    const fold = readFileSync("web/src/ui/Fold.tsx", "utf8");
    expect(fold).toMatch(/<details className="fold"/);
    expect(fold).not.toMatch(/<details[^>]*\bopen\b/);
    expect(result).not.toMatch(/<AmountChart/);
    expect(result).not.toMatch(/kinds\.legend|CLAIM_KINDS/);
    expect(result).not.toMatch(/rowsAnswer|s\.disclaimer/);
  });

  it("the page keeps the version, the checker line and the engine label inside Details, nowhere else", () => {
    const details = result.slice(at('<Fold id="details"'));
    for (const needle of ["limits.version", "<TrustLine", "R.source[source]"]) {
      expect(details, needle).toContain(needle);
      expect(result.slice(0, at('<Fold id="details"')), needle).not.toContain(needle);
    }
  });

  it("the header is one short line in both languages", () => {
    for (const t of [en, hi]) {
      const h = t.result.details.title;
      expect(h.length).toBeLessThan(40);
      expect(h).not.toMatch(/\n/);
    }
  });

  it("the first-screen block (answer, either/or, airport steps) is marked for the screenshot script", () => {
    expect(result).toContain("data-first-screen-end");
  });
});
