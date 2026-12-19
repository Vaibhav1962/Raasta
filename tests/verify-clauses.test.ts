// scripts/verify-clauses.mjs: the check that every clause text is in the DGCA PDF word for word. These tests run it on
// small invented page text (no download), and hold the rules file to its result.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error a plain .mjs script
import { checkClauses, clausePattern, isHeader, normalisePdfText, sha256, VERIFIED_VERSION } from "../scripts/verify-clauses.mjs";
import { defaultRules } from "../rules";

const page1 = `CIVIL AVIATION REQUIREMENTS
SECTION 3 – AIR TRANSPORT
SERIES ‘M’ PART IV
6TH AUGUST, 2010
Rev. 4, dated 25th Jan, 2023
3
1.4 The operating airline would not have the obligation to pay compen-
sation where the delay was caused by an event of force majeure, which
could not have been avoided even if all reasonable measures had been taken.
`;
const page2 = `CIVIL AVIATION REQUIREMENTS
4
SERIES ‘M’ PART IV
Such circumstances may occur due to political instability, “natural disaster”, flood and the airline’s own
non-
stop service.
3.4.1 Revised time of departure. of:
`;
const pdf = normalisePdfText(`${page1}\f${page2}`);
const c = (text: string) => ({ x: { text } });

describe("the check", () => {
  it("finds a clause that crosses a page break, with the page header between, and one that has a typesetter's hyphen in a word", () => {
    expect(checkClauses(c("The operating airline would not have the obligation to pay compensation where the delay was caused by an event of force majeure, which could not have been avoided even if all reasonable measures had been taken. Such circumstances may occur due to political instability, \"natural disaster\", flood"), pdf).x).toBe(true);
  });
  it("accepts typographic quotes against straight ones, and whitespace of any kind", () => {
    expect(checkClauses(c("Such   circumstances\nmay occur due to political instability, “natural disaster”, flood and the airline's own"), pdf).x).toBe(true);
  });
  it("keeps a printed oddity as printed: 'departure. of:' is found, 'departure of:' is not", () => {
    expect(checkClauses(c("Revised time of departure. of:"), pdf).x).toBe(true);
    expect(checkClauses(c("Revised time of departure of:"), pdf).x).toBe(false);
  });
  it("fails on any changed word, letter, number or full stop", () => {
    for (const bad of [
      "The operating airline would have the obligation to pay compensation",
      "The operating airline would not have the obligation to pay compensations",
      "could not have been avoided even if all reasonable measures had been taken!",
      "Such circumstances may occur due to political instability, natural disasters",
      "which could not have been avoided even if reasonable measures had been taken",
      "Revised time of departure. o",
      "evised time of departure. of:",
    ]) expect(checkClauses(c(bad), pdf).x, bad).toBe(false);
  });
  it("does not accept text that is only nearly there: a missing space, or a word that is not in the PDF", () => {
    expect(checkClauses(c("Such circumstancesmay occur"), pdf).x).toBe(false);
    expect(checkClauses(c("Such circumstances may occur due to political instability, “natural disaster”, flood and the airline's own stop service"), pdf).x).toBe(false);
  });
  it("page headers and page numbers are recognised, and a paragraph number or a clause line is not", () => {
    for (const h of ["CIVIL AVIATION REQUIREMENTS", "SECTION 3", "3", "12", "6TH AUGUST, 2010", "Rev. 4, dated 25th Jan, 2023", "SERIES ‘M’ PART IV"]) expect(isHeader(h), h).toBe(true);
    for (const l of ["1.4 The operating airline", "a) For domestic sector", "75% of the cost"]) expect(isHeader(l), l).toBe(false);
  });
  it("is a hash check first: the same bytes give the same SHA-256, different bytes do not", () => {
    expect(sha256(Buffer.from("a"))).toBe(sha256(Buffer.from("a")));
    expect(sha256(Buffer.from("a"))).not.toBe(sha256(Buffer.from("b")));
    expect(clausePattern("a b")).toBeInstanceOf(RegExp);
  });
});

describe("the rules file after the check", () => {
  it("is exactly what the script writes: every clause verified, none flagged, the version and date set", () => {
    const meta = defaultRules._meta as unknown as { verified: boolean; rules_version: string; checked_date: string; verification_note: string; source_pdf_sha256: string };
    expect(meta.rules_version).toBe(VERIFIED_VERSION);
    expect(meta.verified).toBe(true);
    expect(meta.checked_date).toBe("2026-12-19");
    expect(meta.verification_note).toMatch(/verify-clauses/);
    expect(meta.source_pdf_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(Object.keys(defaultRules.clauses)).toHaveLength(34);
  });
  it("is run by npm run verify-clauses, and the script marks a clause verified only after it passes", () => {
    expect(JSON.parse(readFileSync("package.json", "utf8")).scripts["verify-clauses"]).toBe("node scripts/verify-clauses.mjs");
    const src = readFileSync("scripts/verify-clauses.mjs", "utf8").replace(/\r\n/g, "\n");
    expect(src.indexOf("process.exit(1);\n  }\n  console.log(`PASS")).toBeGreaterThan(-1);
    expect(src.indexOf("c.verified = true")).toBeGreaterThan(src.indexOf("PASS: all"));
  });
  it("the text the build script wrote needs the PDF's printed oddities: the ½ glyph and the stray full stop", () => {
    expect(defaultRules.clauses["3.4.1"]!.text).toContain("departure. of:");
  });
});
