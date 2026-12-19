// Legal-safety wording: no screen promises an outcome, and the disclaimer is the same everywhere it appears.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

const DISCLAIMER =
  "Praapya is free and is not a law firm. It shows what DGCA's published rules say and helps you write your own letter. It does not represent you or send anything for you. For advice on your case, ask an advocate.";

function strings(o: unknown, path = ""): [string, string][] {
  if (typeof o === "string") return [[path, o]];
  if (Array.isArray(o)) return o.flatMap((v, i) => strings(v, `${path}[${i}]`));
  if (o && typeof o === "object") return Object.entries(o).flatMap(([k, v]) => strings(v, path ? `${path}.${k}` : k));
  return [];
}

const PROMISES = [/you will win/i, /guaranteed?/i, /you will (?:get|receive)\b/i, /\byou should\b/i];

describe("user-facing strings promise nothing", () => {
  for (const [name, tree] of [["en", en], ["hi", hi]] as const) {
    it(`${name}: no string promises an outcome or tells the passenger what they should do`, () => {
      for (const [path, text] of strings(tree)) for (const re of PROMISES) expect(text, `${name}.${path} matches ${re}`).not.toMatch(re);
    });
  }
  it("'legal advice' appears only as a statement that Praapya is not that", () => {
    for (const [path, text] of strings(en)) {
      if (!/legal advice/i.test(text)) continue;
      expect(text, path).toMatch(/not legal advice|isn[’']t legal advice|not a law firm/i);
    }
  });
});

describe("the disclaimer", () => {
  it("is the exact text in the footer string", () => {
    expect(en.foot.disclaimer.replace(/’/g, "'")).toBe(DISCLAIMER);
  });
  it("has a Hindi version", () => {
    expect(hi.foot.disclaimer).toMatch(/लॉ फ़र्म/);
  });
  it("is in the WRITEUP, which has a Legal and privacy section", () => {
    const w = readFileSync("WRITEUP.md", "utf8").replace(/’/g, "'");
    expect(w).toContain(DISCLAIMER);
    expect(w).toMatch(/## Legal and privacy/);
    expect(w).toMatch(/aviationweather\.gov \(NOAA\/NWS\)/);
    expect(w).toMatch(/No personal data is stored on the server/);
  });
  it("is shown in the footer and on /how", () => {
    expect(readFileSync("web/src/ui/Shell.tsx", "utf8")).toContain("s.foot.disclaimer");
    expect(readFileSync("web/src/screens/HowItDecides.tsx", "utf8")).toContain("s.foot.disclaimer");
  });
});

describe("quoted clause text carries the DGCA link", () => {
  it.each(["screens/Counter.tsx", "screens/ReplyReader.tsx", "ui/ProofPanel.tsx"])("%s", (f) => {
    expect(readFileSync(`web/src/${f}`, "utf8")).toMatch(/DGCA_SOURCE_URL|c\.sourceUrl/);
  });
});
