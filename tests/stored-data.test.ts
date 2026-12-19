// What Praapya keeps in the browser for a claim being followed (60 days): exactly these fields, and no name, phone number,
// email address or booking reference (PNR). README "What is kept on the device" lists the same fields, and a test below
// holds the list to what is really written.

import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { emptyForm, type Form } from "../web/src/lib/form";
import { emptyLadder } from "../web/src/lib/ladder";
import { runMessage } from "../web/src/lib/pipeline";
import { FOLLOWED_DAYS, fromStored, isFollowed, KEY, loadClaim, personal, toStored, type ClaimState } from "../web/src/lib/store";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

const blank: ClaimState = { message: "", parsed: null, form: emptyForm, sources: {}, name: "", ladder: emptyLadder, serverClaimId: "", sample: null, savedAt: "" };
const NAME = "Asha Verma";
const PHONE = "+91 98765 43210";
const EMAIL = "asha.verma@example.com";
const PNR = "XK7P2Q";
const MESSAGE = `IndiGo: Dear ${NAME}, your flight 6E 2134 Delhi to Mumbai on 20 Dec at 06:00 is cancelled due to operational reasons. PNR ${PNR}. Call ${PHONE} or write to ${EMAIL}.`;
const now = new Date("2026-12-19T10:00:00Z");
const today = { y: 2026, m: 12, d: 19 };

/** A claim being followed, as full as a passenger can make it: every form field filled, a name typed, a Case ID typed, all five letters sent. */
function followed(): ClaimState {
  const form: Form = {
    event: "cancellation", airline: "IndiGo", flightNumber: "6E 2134", from: "DEL", to: "BOM", dep: "2026-12-20T06:00", arr: "2026-12-20T08:10",
    told: "2026-12-19T09:00", reason: "operational reasons", contact: "no", fare: "5200", delayed: "", checkedIn: "yes", domestic: "yes", oversold: "", alt: "none", altAt: "",
  };
  const sources = Object.fromEntries(Object.keys(form).map((k) => [k, "entered"])) as ClaimState["sources"];
  return {
    ...blank, message: MESSAGE, parsed: { looksLikeFlightMessage: true } as ClaimState["parsed"], form, sources, name: NAME,
    ladder: { sent: { customer_care: "2026-12-19T10:00", nodal_officer: "2026-12-20T10:00" }, caseId: "CASE-2026-0001", reply: { at: "2026-12-21T10:00", outcome: "refused" } },
    serverClaimId: "abcdefghijklmnopqrstuv",
  };
}
const written = (s: ClaimState) => JSON.stringify(toStored(s, now));

describe("a claim being followed", () => {
  it("is the one kept 60 days", () => {
    expect(isFollowed(followed())).toBe(true);
    expect(FOLLOWED_DAYS).toBe(60);
  });

  it("is stored with exactly these fields, and no others", () => {
    const stored = JSON.parse(written(followed())) as Record<string, unknown>;
    expect(Object.keys(stored).sort()).toEqual(["form", "ladder", "parsed", "savedAt", "serverClaimId", "sample", "sources"].sort());
    expect(Object.keys(stored.form as object).sort()).toEqual(Object.keys(emptyForm).sort());
    expect(Object.keys(stored.form as object).sort()).toEqual(
      ["event", "airline", "flightNumber", "from", "to", "dep", "arr", "told", "reason", "contact", "fare", "delayed", "checkedIn", "domestic", "oversold", "alt", "altAt"].sort(),
    );
    expect(Object.keys(stored.ladder as object).sort()).toEqual(["caseId", "reply", "sent"]);
    expect(Object.keys((stored.ladder as { reply: object }).reply).sort()).toEqual(["at", "outcome"]);
    expect(stored.parsed).toEqual({ looksLikeFlightMessage: true });
    expect(stored.serverClaimId).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });

  it("holds no name, phone number, email address or PNR: not as a field, and not as a value anywhere in what is written", () => {
    const json = written(followed());
    for (const v of [NAME, "Asha", "Verma", PHONE, "98765", "43210", EMAIL, "@", PNR]) expect(json, v).not.toContain(v);
    for (const key of ["name", "phone", "mobile", "email", "pnr", "passenger", "booking", "message"]) expect(json.toLowerCase(), key).not.toMatch(new RegExp(`"${key}[a-z]*":`));
  });

  it("holds none of them when everything is read from a message that has them all in it (the parser does not carry them into the form)", () => {
    const r = runMessage(MESSAGE, today, { arrival: "2026-12-20T08:10", told: "2026-12-19T09:00", contact: "no", checkedIn: "yes" });
    const json = written({ ...blank, message: MESSAGE, form: r.form, sources: r.sources, parsed: r.parsed, ladder: { sent: { customer_care: "2026-12-19T10:00" }, caseId: "" } });
    for (const v of [NAME, PHONE, "98765", EMAIL, PNR]) expect(json, v).not.toContain(v);
    expect(r.form.flightNumber).toBe("6E 2134");
  });

  it("the name is not read back from a stored entry that has one (written by an earlier version), and is removed from it on load", () => {
    const old = JSON.stringify({ ...JSON.parse(written(followed())), name: NAME });
    expect(fromStored(old, blank, now)!.name).toBe("");
    const store = new Map<string, string>([[KEY, old]]);
    const claim = loadClaim({ getItem: (k) => store.get(k) ?? null, removeItem: (k) => void store.delete(k), setItem: (k, v) => void store.set(k, v) }, blank, now);
    expect(claim.name).toBe("");
    expect(store.get(KEY)).not.toContain(NAME);
    expect(JSON.parse(store.get(KEY)!).savedAt).toBe(JSON.parse(old).savedAt);
  });

  it("a free-text field that holds an email address or a phone number is not written (the reason, the flight number, the fare, the Case ID)", () => {
    const s = followed();
    const dirty = { ...s, form: { ...s.form, reason: `call ${PHONE}`, flightNumber: EMAIL, fare: "98765 43210 00" }, ladder: { ...s.ladder, caseId: `${NAME} ${EMAIL}` } };
    const stored = JSON.parse(written(dirty)) as { form: Form; ladder: { caseId: string } };
    expect([stored.form.reason, stored.form.flightNumber, stored.form.fare, stored.ladder.caseId]).toEqual(["", "", "", ""]);
    expect(written(dirty)).not.toContain("98765");
  });

  it("the check does not wipe what is normal: a flight number, a fare, a Case ID, a date", () => {
    for (const ok of ["6E 2134", "AI 677", "5200", "52,000", "CASE-2026-0001", "2026-12-20T06:00", "operational reasons", "air traffic control"]) expect(personal(ok), ok).toBe(false);
    for (const bad of ["a@b.co", PHONE, "9876543210", "+91-98765-43210", "(022) 2456 7890"]) expect(personal(bad), bad).toBe(true);
  });
});

describe("the other things the page keeps", () => {
  it("the only browser storage the code writes is the claim, the language choice and the intro's note for the visit", () => {
    const uses: string[] = [];
    const walk = (dir: string): void => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = `${dir}/${e.name}`;
        if (e.isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(e.name) && /(?:local|session)Storage\.setItem|storage\.setItem|\.setItem\(/.test(readFileSync(p, "utf8"))) uses.push(p);
      }
    };
    walk("web/src");
    expect(uses.sort()).toEqual(["web/src/lib/store.ts", "web/src/state/claim.tsx", "web/src/state/lang.tsx", "web/src/ui/Intro.tsx"]); // store.ts holds the claim's own rewrite on load; claim.tsx the write
    expect(readFileSync("web/src/state/lang.tsx", "utf8")).toContain('const KEY = "praapya.lang"');
    expect(readFileSync("web/src/ui/Intro.tsx", "utf8")).toContain("sessionStorage");
    expect(readFileSync("web/src/lib/store.ts", "utf8")).not.toMatch(/cookie|indexedDB/i);
  });
});

describe("what the page and the README say about it", () => {
  it("the privacy screen no longer says the name is kept, in either language, and says what is", () => {
    for (const p of [en.privacy, hi.privacy]) {
      const kept = JSON.stringify(p.sections[0]);
      expect(kept).not.toMatch(/name you type for the letter, and which|पत्र के लिए लिखा गया नाम, और/);
    }
    expect(en.privacy.sections[0]!.items.join(" ")).toMatch(/No name, phone number, email address or booking reference \(PNR\) is kept/);
    expect(en.privacy.sections[0]!.items.join(" ")).toContain("Case ID");
    expect(hi.privacy.sections[0]!.items.length).toBe(en.privacy.sections[0]!.items.length);
  });

  it("the README lists every stored field, and says the name and the rest are not kept", () => {
    const readme = readFileSync("README.md", "utf8");
    const section = readme.slice(readme.indexOf("## What is kept on the device"), readme.indexOf("\n## ", readme.indexOf("## What is kept on the device") + 5));
    expect(section.length).toBeGreaterThan(200);
    for (const k of [...Object.keys(emptyForm), "sources", "sent", "caseId", "reply", "serverClaimId", "savedAt", "looksLikeFlightMessage"]) expect(section, k).toContain(`\`${k}\``);
    expect(section).toMatch(/no name, phone number, email address or PNR/i);
    expect(section).toContain("60 days");
  });
});
