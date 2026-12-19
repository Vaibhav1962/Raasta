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

  it("has no Send (mailto) button at all, and Open in Gmail only as a sample (see tests/gmail-open.test.ts)", () => {
    expect(component).not.toMatch(/\{c\.send\}/);
    expect(component).toMatch(/<GmailOpen [^>]*\bsample\b[^>]*>/);
    expect(component).not.toMatch(/stage="(nodal_officer|appellate_authority)"/);
  });

  it("lets Copy through, and builds the letter with the placeholder name", () => {
    expect(component).toMatch(/copyText\(chosen\.text\)/);
    expect(helper).toMatch(/name: PREVIEW_NAME/);
  });

  it("carries no notice of its own: the sample notice is the one at the top of the page, said once", () => {
    expect(component).not.toMatch(/c\.preview\.(badge|note|name|sendOff|copyNote)/);
    expect(result).toMatch(/sample-banner/);
    expect((result.match(/sample-banner/g) ?? []).length).toBe(1);
    for (const t of [en, hi]) expect(t.claim.preview.badge.length).toBeGreaterThan(0); // the strings stay, unused
  });
});

describe("the button row", () => {
  it("Open in Gmail and Copy are one action row: Gmail first, Copy as its child", () => {
    const g = component.indexOf("<GmailOpen");
    expect(g).toBeGreaterThan(-1);
    expect(component.slice(g)).toMatch(/<GmailOpen[\s\S]*?>\s*<Button[\s\S]*?c\.copy[\s\S]*?<\/GmailOpen>/);
    expect(read("web/src/ui/GmailOpen.tsx")).toContain('className="gmail__row"');
  });
});

describe("where the preview sits on the result screen", () => {
  it("only on a sample, directly after the airport steps and before the cards", () => {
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
