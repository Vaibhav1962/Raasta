import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { liveFunctions } from "../web/src/lib/liveFunctions";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

describe("the Built on AWS panel lists only what this copy has an address for", () => {
  it("no addresses: nothing is live", () => {
    expect(liveFunctions(undefined)).toEqual([]);
    expect(liveFunctions({})).toEqual([]);
    expect(liveFunctions({ VITE_METAR_URL: "" })).toEqual([]);
  });
  it("each address makes its own function live and no other", () => {
    expect(liveFunctions({ VITE_DECIDE_URL: "https://x" })).toEqual(["decide"]);
    expect(liveFunctions({ VITE_AUDIO_URL: "https://x" })).toEqual(["audio"]);
    expect(liveFunctions({ VITE_METAR_URL: "https://x" })).toEqual(["weather"]);
    expect(liveFunctions({ VITE_RULE_STATUS_URL: "https://x" })).toEqual(["ruleStatus"]);
  });
  it("the follow-up needs all four of its addresses, as lib/ladderApi.ts does", () => {
    const four = { VITE_CLAIM_CREATE_URL: "a", VITE_CLAIM_READ_URL: "b", VITE_LADDER_START_URL: "c", VITE_LADDER_EVENT_URL: "d" };
    expect(liveFunctions(four)).toEqual(["followup"]);
    for (const k of Object.keys(four)) {
      const { [k]: _omit, ...three } = four as Record<string, string>;
      expect(liveFunctions(three)).toEqual([]);
    }
  });
  it("the page reads the same variables the calls use, and both languages have every line", () => {
    for (const lg of [en, hi]) {
      expect(Object.keys(lg.how.aws.live.items).sort()).toEqual(["audio", "decide", "followup", "ruleStatus", "weather"]);
      expect(lg.how.aws.live.none.length).toBeGreaterThan(20);
    }
    const src = readFileSync("web/src/lib/liveFunctions.ts", "utf8");
    for (const v of ["VITE_DECIDE_URL", "VITE_AUDIO_URL", "VITE_METAR_URL", "VITE_RULE_STATUS_URL", "VITE_CLAIM_CREATE_URL", "VITE_CLAIM_READ_URL", "VITE_LADDER_START_URL", "VITE_LADDER_EVENT_URL"]) expect(src).toContain(v);
  });
  it("the fare line points at the box on the same screen, not a previous screen", () => {
    expect(en.result.why.fareAdd).not.toContain("previous screen");
    expect(JSON.stringify(hi)).not.toContain("पिछली स्क्रीन");
  });
});
