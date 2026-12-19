// What the page keeps on the device: never the pasted message, 7 days (60 for a claim being followed), and a way to clear it.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { emptyForm } from "../web/src/lib/form";
import { emptyLadder, markSent } from "../web/src/lib/ladder";
import { parseMessage } from "../web/src/lib/parseMessage";
import { DRAFT_DAYS, FOLLOWED_DAYS, KEY, OLD_KEYS, clearClaim, fromStored, loadClaim, retentionDays, toStored, type ClaimState } from "../web/src/lib/store";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

const blank: ClaimState = { message: "", parsed: null, form: emptyForm, sources: {}, name: "", ladder: emptyLadder, serverClaimId: "", sample: null, savedAt: "" };
const SECRET = "Dear Customer, due to operational reasons your flight 6E 2134 DEL–BLR on 18 Dec, scheduled 06:00, stands cancelled. Call 9876543210.";
const parsed = parseMessage(SECRET, { y: 2026, m: 12, d: 17 });
const claim: ClaimState = { ...blank, message: SECRET, parsed, form: { ...emptyForm, airline: "IndiGo", flightNumber: "6E 2134", reason: "operational reasons" }, name: "A Passenger" };
const at = (iso: string) => new Date(iso);
const DAY = 86_400_000;

class Mem {
  data = new Map<string, string>();
  getItem = (k: string) => this.data.get(k) ?? null;
  setItem = (k: string, v: string) => void this.data.set(k, v);
  removeItem = (k: string) => void this.data.delete(k);
}

describe("what is written down", () => {
  const json = JSON.stringify(toStored(claim, at("2026-12-18T10:00:00Z")));

  it("not the pasted message, nor any text, value or position read from it", () => {
    expect(json).not.toContain("Dear Customer");
    expect(json).not.toContain("9876543210");
    expect(json).not.toContain("stands cancelled");
    expect(JSON.parse(json)).not.toHaveProperty("message");
    expect(JSON.parse(json).parsed).toEqual({ looksLikeFlightMessage: true });
  });

  it("the facts: the form and where each came from. The name typed for the letter is not kept (tests/stored-data.test.ts)", () => {
    const back = JSON.parse(json) as ClaimState;
    expect(back.form.flightNumber).toBe("6E 2134");
    expect(back.form.reason).toBe("operational reasons");
    expect(back).not.toHaveProperty("name");
    expect(json).not.toContain("A Passenger");
  });

  it("the claim's source code never writes the message", () => {
    const src = readFileSync("web/src/state/claim.tsx", "utf8");
    expect(src).toContain("toStored(state");
    expect(src).not.toMatch(/setItem\(KEY, JSON\.stringify\(\{\s*\.\.\.state/);
    expect(src).not.toMatch(/JSON\.stringify\(state\)/);
  });
});

describe("how long", () => {
  const saved = JSON.stringify(toStored(claim, at("2026-12-10T10:00:00Z")));
  it("a draft is kept 7 days after the last change, not longer", () => {
    expect(DRAFT_DAYS).toBe(7);
    expect(fromStored(saved, blank, at("2026-12-16T10:00:00Z"))).not.toBeNull();
    expect(fromStored(saved, blank, new Date(at("2026-12-10T10:00:00Z").getTime() + 7 * DAY))).not.toBeNull();
    expect(fromStored(saved, blank, new Date(at("2026-12-10T10:00:00Z").getTime() + 7 * DAY + 1000))).toBeNull();
  });
  it("a claim being followed is kept 60 days, because its steps are 15 days apart", () => {
    const followed: ClaimState = { ...claim, ladder: markSent(emptyLadder, "customer_care", "2026-12-10T09:00") };
    expect(retentionDays(followed)).toBe(FOLLOWED_DAYS);
    const raw = JSON.stringify(toStored(followed, at("2026-12-10T10:00:00Z")));
    expect(fromStored(raw, blank, at("2026-12-30T10:00:00Z"))).not.toBeNull();
    expect(fromStored(raw, blank, at("2027-02-15T10:00:00Z"))).toBeNull();
  });
  it("a sample is never 'followed'", () => {
    expect(retentionDays({ ladder: markSent(emptyLadder, "customer_care", "2026-12-10T09:00"), sample: { dayId: "samples", passengerId: "x" } })).toBe(DRAFT_DAYS);
  });
  it("a record with no date, a future date or broken JSON is dropped", () => {
    expect(fromStored('{"form":{}}', blank, at("2026-12-18T00:00:00Z"))).toBeNull();
    expect(fromStored(JSON.stringify({ savedAt: "2030-01-01T00:00:00Z" }), blank, at("2026-12-18T00:00:00Z"))).toBeNull();
    expect(fromStored("{not json", blank, at("2026-12-18T00:00:00Z"))).toBeNull();
  });
});

describe("loading", () => {
  it("a fresh visit has an empty paste box even when facts were kept", () => {
    const mem = new Mem();
    mem.setItem(KEY, JSON.stringify(toStored(claim, at("2026-12-18T10:00:00Z"))));
    const loaded = loadClaim(mem, blank, at("2026-12-19T10:00:00Z"));
    expect(loaded.message).toBe("");
    expect(loaded.form.flightNumber).toBe("6E 2134");
  });
  it("the older key, which held the pasted message, is erased the first time", () => {
    const mem = new Mem();
    for (const k of OLD_KEYS) mem.setItem(k, JSON.stringify({ message: SECRET, savedAt: "2026-12-18T10:00:00Z" }));
    expect(OLD_KEYS).toContain("praapya.claim.v2");
    loadClaim(mem, blank, at("2026-12-18T11:00:00Z"));
    for (const k of OLD_KEYS) expect(mem.getItem(k)).toBeNull();
  });
  it("an expired record is removed, not just ignored", () => {
    const mem = new Mem();
    mem.setItem(KEY, JSON.stringify(toStored(claim, at("2026-11-01T10:00:00Z"))));
    expect(loadClaim(mem, blank, at("2026-12-18T10:00:00Z"))).toBe(blank);
    expect(mem.getItem(KEY)).toBeNull();
  });
  it("blocked storage gives a blank claim, not an error", () => {
    const blocked = { getItem: () => { throw new Error("blocked"); }, removeItem: () => { throw new Error("blocked"); } };
    expect(loadClaim(blocked, blank)).toBe(blank);
    expect(() => clearClaim({ removeItem: () => { throw new Error("blocked"); } })).not.toThrow();
  });
});

describe("clearing", () => {
  it("'Clear my data' removes the claim and the older key", () => {
    const mem = new Mem();
    mem.setItem(KEY, "x");
    mem.setItem("praapya.claim.v2", "y");
    mem.setItem("praapya.lang", "hi");
    clearClaim(mem);
    expect(mem.getItem(KEY)).toBeNull();
    expect(mem.getItem("praapya.claim.v2")).toBeNull();
    expect(mem.getItem("praapya.lang")).toBe("hi"); // the language choice is not about a claim
  });
  it("is a visible control in the footer, in both languages, and clears memory too", () => {
    const shell = readFileSync("web/src/ui/Shell.tsx", "utf8");
    expect(shell).toMatch(/clearAll\(\);/);
    expect(shell).toContain("{s.foot.clear}");
    expect(en.foot.clear).toBe("Clear my data");
    expect(hi.foot.clear.length).toBeGreaterThan(5);
    const claimSrc = readFileSync("web/src/state/claim.tsx", "utf8");
    expect(claimSrc).toMatch(/clearAll = useCallback\(\(\) => \{\s*clearClaim\(localStorage\);[\s\S]*?setState\(blank\)/);
  });
  it("sending the claim clears the draft", () => {
    const src = readFileSync("web/src/screens/Claim.tsx", "utf8");
    expect(src).toMatch(/markSent\(l, "customer_care", nowLocal\(\)\)\);[\s\S]*?clearDraft\(\);/);
  });
});
