// On a sample result screen the claim letter is shown as a preview: the whole letter, a placeholder name, Copy
// allowed, and nothing that could reach an airline (no Send, no Gmail link, no mailto, no airline address).

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { defaultRules } from "../rules";
import { PREVIEW_NAME, previewLetter } from "../web/src/lib/claimPreview";
import { runSample, sampleList } from "../web/src/lib/samples";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

const today = { y: 2026, m: 12, d: 18 };
const read = (p: string) => readFileSync(p, "utf8");
const component = read("web/src/ui/ClaimPreview.tsx");
const helper = read("web/src/lib/claimPreview.ts");
const result = read("web/src/screens/Result.tsx");

/** Every email address in the airline directory. */
function directoryEmails(): string[] {
  const out: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === "string") {
      for (const m of v.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g)) out.push(m[0]);
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(JSON.parse(read("data/airlines.json")));
  return out;
}

describe("the preview letter, for every sample", () => {
  const emails = directoryEmails();
  it("the directory has addresses, so the checks below mean something", () => {
    expect(emails.length).toBeGreaterThan(0);
  });

  for (const smp of sampleList()) {
    it(`${smp.id}: whole letter, placeholder name, passes the checker, no address`, () => {
      const run = runSample(smp, today);
      expect(run.decision.status).toBe("ok");
      if (run.decision.status !== "ok") return;
      const chosen = previewLetter({ outcome: run.decision, facts: run.facts, rules: defaultRules, airline: run.form.airline, from: run.form.from.trim(), to: run.form.to.trim() });
      expect(chosen.check.ok).toBe(true);
      expect(chosen.text).toContain(`Regards,\n${PREVIEW_NAME}`);
      expect(chosen.text).not.toContain("[your name]");
      expect(chosen.text).not.toMatch(/@/);
      expect(chosen.text).not.toMatch(/mailto:|mail\.google|https?:\/\//i);
      for (const e of emails) expect(chosen.text).not.toContain(e);
    });
  }
});

describe("the preview component has nothing that can send", () => {
  it("has no mailto or Gmail link, no airline address, no navigation or window.open", () => {
    for (const src of [component, helper]) {
      expect(src).not.toMatch(/mailtoHref|gmailHref|letterSubject|airlineEntry|recipientFor|directory/);
      expect(src).not.toMatch(/mailto:|mail\.google|href\s*=|window\.location|window\.open|<a[\s>]/);
      expect(src).not.toMatch(/@[\w-]+\.[a-z]{2,}/i);
    }
  });

  it("shows Send (mailto) switched off, with no handler, and Open in Gmail only as a sample (see tests/gmail-open.test.ts)", () => {
    const send = component.match(/<Button[^>]*>\s*\{c\.send\}/)?.[0] ?? "";
    expect(send).toMatch(/\bdisabled\b/);
    expect(send).not.toMatch(/onClick/);
    expect(component).toMatch(/<GmailOpen [^>]*\bsample\b[^>]*\/>/);
    expect(component).not.toMatch(/stage="(nodal_officer|appellate_authority)"/);
  });

  it("lets Copy through, and builds the letter with the placeholder name", () => {
    expect(component).toMatch(/copyText\(chosen\.text\)/);
    expect(helper).toMatch(/name: PREVIEW_NAME/);
  });

  it("is labelled as a preview in both languages", () => {
    expect(component).toMatch(/c\.preview\.badge/);
    for (const t of [en, hi]) {
      expect(t.claim.preview.badge.length).toBeGreaterThan(0);
      expect(t.claim.preview.note).not.toMatch(/\{/);
      expect(t.claim.preview.sendOff.length).toBeGreaterThan(0);
    }
  });
});

describe("the button row", () => {
  const css = read("web/src/ui/result.css");

  it("Send and Copy are in one row container, Open in Gmail follows it, and the notes come last", () => {
    const row = component.indexOf('className="claimpreview__buttons"');
    const notes = component.indexOf('className="claimpreview__notes"');
    expect(row).toBeGreaterThan(-1);
    expect(notes).toBeGreaterThan(row);
    const inRow = component.slice(row, component.indexOf("<GmailOpen"));
    for (const label of ["c.send", "c.copy"]) expect(inRow, label).toContain(label);
    expect(component.indexOf("<GmailOpen")).toBeLessThan(notes);
    expect(inRow).not.toMatch(/className="small"/);
    expect(component.slice(notes)).toContain("c.preview.sendOff");
  });

  it("from 720 px the two buttons sit side by side; on a phone they stack", () => {
    expect(css).toMatch(/\.claimpreview__buttons \{\s*display: grid;/);
    expect(css).toMatch(/@media \(min-width: 720px\) \{\s*\.claimpreview__buttons \{\s*grid-template-columns: repeat\(2, max-content\);/);
  });
});

describe("where the preview sits on the result screen", () => {
  it("only on a sample, directly after Do this now and before the cards", () => {
    expect(result).toMatch(/\{sample && !nothingOwed && <ClaimPreview \/>\}/);
    const donow = result.indexOf('<section className="donow"');
    const preview = result.indexOf("<ClaimPreview />");
    const cards = result.indexOf('className="nextcards"');
    expect(donow).toBeGreaterThan(-1);
    expect(preview).toBeGreaterThan(donow);
    expect(cards).toBeGreaterThan(preview);
  });

  it("the real claim screen still turns a sample away", () => {
    expect(read("web/src/screens/Claim.tsx")).toMatch(/if \(sample\) return <Navigate to="\/result" replace \/>/);
  });
});
