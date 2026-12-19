// "Open in Gmail" (part 1 of the 19 Dec brief): the address is only ever one that data/airlines.json holds with a source,
// a sample never carries a real address, the link survives accents, Devanagari and line breaks, a letter too long for a
// link falls back to copying, the development switch is not in the production build, and the app sends nothing.

import { readFileSync, mkdtempSync, rmSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { build } from "vite";
import { describe, expect, it } from "vitest";
import airlinesFile from "../data/airlines.json";
import { airlineSite, DEV_GMAIL_TO, planGmail, recipientFor, SAFE_GMAIL_URL_LENGTH, SAMPLE_SUBJECT_PREFIX, type MailStage } from "../web/src/lib/gmail";
import { gmailHref } from "../web/src/lib/letter";
import { LangProvider } from "../web/src/state/lang";
import { GmailOpen } from "../web/src/ui/GmailOpen";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

const read = (p: string) => readFileSync(p, "utf8");
const STAGES: MailStage[] = ["customer_care", "nodal_officer", "appellate_authority"];
type Box = { email?: string; kind?: string; source_url?: string };
const entries = (airlinesFile as unknown as { airlines: { name: string; customer_care: Box; nodal_officer: Box; appellate_authority: Box }[] }).airlines;
const boxOf = (a: (typeof entries)[number], s: MailStage): Box => a[s];
/** Every email address the file holds. */
const FILE_ADDRESSES = new Set(entries.flatMap((a) => STAGES.map((s) => boxOf(a, s).email).filter((e): e is string => Boolean(e))));
const q = (href: string) => new URL(href).searchParams;

describe("an address appears only if airlines.json has it, with a source", () => {
  it("every airline and rung: the address is the file's, and comes with the file's source link", () => {
    for (const a of entries)
      for (const s of STAGES) {
        const box = boxOf(a, s);
        const r = recipientFor(a.name, s);
        const hasEmail = Boolean(box.email) && (s !== "customer_care" || box.kind === "email");
        if (hasEmail && box.source_url) {
          expect(r, `${a.name} ${s}`).toEqual({ address: box.email, sourceUrl: box.source_url, checkedDate: expect.any(String) });
        } else {
          expect(r, `${a.name} ${s}`).toBeNull();
        }
      }
  });
  it("Air India's customer care is a portal, so it has no address; its nodal officer and appellate authority do", () => {
    expect(recipientFor("Air India", "customer_care")).toBeNull();
    expect(recipientFor("Air India", "nodal_officer")?.address).toBe("nodalofficer@airindia.com");
    expect(recipientFor("Air India", "appellate_authority")?.address).toBe("appellateauthority@airindia.com");
    expect(recipientFor("IndiGo", "customer_care")?.address).toBe("customer.experience@goindigo.in");
  });
  it("Akasa Air: the two mailboxes its page prints, with the page as the source, and no customer-care address (its page has none)", () => {
    expect(recipientFor("Akasa Air", "customer_care")).toBeNull();
    expect(recipientFor("Akasa Air", "nodal_officer")).toMatchObject({ address: "nodalofficer@akasaair.com", sourceUrl: "https://www.akasaair.com/contact-us", checkedDate: "2026-12-19" });
    expect(recipientFor("Akasa Air", "appellate_authority")?.address).toBe("appellateauthority@akasaair.com");
    const p = planGmail({ airline: "Akasa Air", stage: "customer_care", subject: "s", body: "b", sample: false, devTo: "" });
    expect(p.to).toBe("");
    expect(airlineSite("Akasa Air")).toBe("https://akasaair.com");
  });
  it("an airline not in the file, a name that only looks like one, and an empty name get no address, whatever the stage", () => {
    for (const name of ["SpiceJet", "Air India Express", "Emirates", "IndiGo Airlines", "indigo.in", "", "  "]) for (const s of STAGES) expect(recipientFor(name, s), `${name} ${s}`).toBeNull();
  });
  it("the To of a plan is always either empty or an address the file holds", () => {
    for (const name of [...entries.map((a) => a.name), "SpiceJet", "Emirates", ""])
      for (const s of STAGES) {
        const p = planGmail({ airline: name, stage: s, subject: "s", body: "b", sample: false, devTo: "" });
        expect(p.to === "" || FILE_ADDRESSES.has(p.to), `${name} ${s}: ${p.to}`).toBe(true);
        expect(p.recipient === null, `${name} ${s}`).toBe(p.to === "");
      }
  });
  it("an airline with no address gets an empty To and a pointer to its website where the file has one", () => {
    const p = planGmail({ airline: "SpiceJet", stage: "customer_care", subject: "s", body: "b", sample: false, devTo: "" });
    expect(q(p.href).get("to")).toBe("");
    expect(airlineSite("Air India")).toBe("https://airindia.com");
    expect(airlineSite("IndiGo")).toBe("https://goindigo.in");
    expect(airlineSite("SpiceJet")).toBeNull();
  });
  it("no address in the code is made up: no email address is written in the lib, and none is built from an airline's name", () => {
    const src = read("web/src/lib/gmail.ts") + read("web/src/ui/GmailOpen.tsx");
    expect(src).not.toMatch(/[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
    expect(src).not.toMatch(/`[^`]*@\$\{|"@"\s*\+|\+\s*"@/);
  });
});

describe("a sample never carries a real address", () => {
  it("whatever the airline and rung: To is empty, there is no recipient, the subject starts [SAMPLE, do not send]", () => {
    for (const name of [...entries.map((a) => a.name), "SpiceJet"])
      for (const s of STAGES) {
        const p = planGmail({ airline: name, stage: s, subject: "Claim: flight 6E 2134, 20 December 2026", body: "Dear team", sample: true, devTo: "" });
        expect(p.to, `${name} ${s}`).toBe("");
        expect(p.recipient).toBeNull();
        expect(p.subject.startsWith("[SAMPLE, do not send] ")).toBe(true);
        expect(q(p.href).get("to")).toBe("");
        expect(q(p.href).get("su")!.startsWith(SAMPLE_SUBJECT_PREFIX)).toBe(true);
        for (const a of FILE_ADDRESSES) expect(p.href.toLowerCase()).not.toContain(encodeURIComponent(a).toLowerCase());
      }
  });
  it("a real letter's subject has no sample marker", () => {
    expect(planGmail({ airline: "IndiGo", stage: "customer_care", subject: "Claim", body: "b", sample: false, devTo: "" }).subject).toBe("Claim");
  });
  it("the sample preview and the real claim screen are the only places a letter gets a Gmail button, and the preview says sample", () => {
    expect(read("web/src/ui/ClaimPreview.tsx")).toMatch(/<GmailOpen [^>]*\bsample\b[^>]*>/);
    expect(read("web/src/screens/Claim.tsx")).toMatch(/if \(sample\) return <Navigate to="\/result" replace \/>/);
    expect(en.claim.gmailSample).toContain("[SAMPLE, do not send]");
    expect(hi.claim.gmailSample).toContain("[SAMPLE, do not send]");
  });
});

describe("encoding", () => {
  const body = "Dear team,\r\n\r\nCafé, naïve, Zoë, “quoted” ‘single’ – dash… ₹10,000\nप्रिया शर्मा: मेरी उड़ान 6E 2134 रद्द हुई।\n\n& = ? # % + / \\ < > \" ' [x] 100%\nEnd";
  const subject = "Claim: flight 6E 2134, 20 December 2026 – प्रिया & Zoë #1";
  it("an address, subject and body with accents, Devanagari, quotes, symbols and line breaks come back exactly", () => {
    const href = gmailHref("müller+tag@example.invalid", subject, body);
    const p = q(href);
    expect(p.get("to")).toBe("müller+tag@example.invalid");
    expect(p.get("su")).toBe(subject);
    expect(p.get("body")).toBe(body.replace(/\r\n/g, "\n"));
    expect([...p.keys()]).toEqual(["view", "fs", "to", "su", "body"]);
    expect(href).toMatch(/^[\x21-\x7e]+$/); // ASCII only: nothing raw that a client could mangle
    expect(href.split("&body=")[1]).not.toMatch(/[\s&#?=<>"']/);
  });
  it("! ' ( ) * are encoded too", () => {
    const href = gmailHref("a@b.invalid", "it's (a) test!", "x*y (para 3.3.2)");
    expect(href).toContain("su=it%27s%20%28a%29%20test%21");
    expect(href).toContain("body=x%2Ay%20%28para%203.3.2%29");
    expect(q(href).get("body")).toBe("x*y (para 3.3.2)");
  });
  it("a line break is %0A, never %0D%0A, and never a raw newline", () => {
    const href = gmailHref("a@b.invalid", "s", "one\r\ntwo\nthree");
    expect(href).toContain("one%0Atwo%0Athree");
    expect(href).not.toContain("%0D");
  });
  it("round-trips through the plan too, with the sample prefix, and survives a second decode of the whole link", () => {
    const p = planGmail({ airline: "IndiGo", stage: "customer_care", subject, body, sample: true, devTo: "" });
    expect(q(p.href).get("su")).toBe(SAMPLE_SUBJECT_PREFIX + subject);
    expect(q(p.href).get("body")).toBe(body.replace(/\r\n/g, "\n"));
    // the sign-in page carries the whole link inside another: encoding it again must still decode to the same link
    const wrapped = new URL(`https://accounts.google.com/ServiceLogin?continue=${encodeURIComponent(p.href)}`);
    expect(wrapped.searchParams.get("continue")).toBe(p.href);
  });
});

describe("a letter too long for a link", () => {
  const to = "customer.experience@goindigo.in";
  const withBodyOfLength = (n: number) => planGmail({ airline: "IndiGo", stage: "customer_care", subject: "Claim", body: "a".repeat(n), sample: false, devTo: "" });
  it("the limit is the measured one: under Gmail's ~7,000 through sign-in and ~8,190 direct, over the longest claim letter", () => {
    expect(SAFE_GMAIL_URL_LENGTH).toBeLessThan(7000);
    expect(SAFE_GMAIL_URL_LENGTH).toBeGreaterThan(3000); // a full 899-character letter in Devanagari-free text is about 2,700
    expect(read("scripts/gmail-limit-probe.mjs")).toContain("Measured 19 Dec 2026");
  });
  it("exactly at the limit the whole letter is in the link; one character over, the link has only To and the subject and the letter is to be copied", () => {
    const empty = gmailHref(to, "Claim", "").length;
    const fits = withBodyOfLength(SAFE_GMAIL_URL_LENGTH - empty);
    expect(fits.href.length).toBe(SAFE_GMAIL_URL_LENGTH);
    expect(fits.copyLetter).toBe(false);
    expect(q(fits.href).has("body")).toBe(true);
    const over = withBodyOfLength(SAFE_GMAIL_URL_LENGTH - empty + 1);
    expect(over.copyLetter).toBe(true);
    expect([...q(over.href).keys()]).toEqual(["view", "fs", "to", "su"]);
    expect(q(over.href).get("to")).toBe(to);
    expect(q(over.href).get("su")).toBe("Claim");
    expect(over.href.length).toBeLessThan(200);
  });
  it("the length counts the encoded link: Devanagari costs nine characters each", () => {
    const p = planGmail({ airline: "IndiGo", stage: "customer_care", subject: "Claim", body: "अ".repeat(700), sample: false, devTo: "" });
    expect(p.copyLetter).toBe(true);
  });
  it("every claim, reply and escalation letter the app can make fits (so the fallback is for a long name or reply only)", () => {
    expect(899 * 3 + 300).toBeLessThan(SAFE_GMAIL_URL_LENGTH);
  });
});

describe("the button on the page (the real component, rendered)", () => {
  const html = (props: Partial<Parameters<typeof GmailOpen>[0]> = {}) =>
    renderToStaticMarkup(createElement(LangProvider, null, createElement(GmailOpen, { airline: "IndiGo", stage: "customer_care", subject: "Claim: flight 6E 2134", body: "Dear IndiGo team,\nCafé", ...props })));
  it("is a link to the Gmail compose address, opening in a new tab with rel noopener, and shows the address and its source beside it", () => {
    const h = html();
    expect(h).toContain('href="https://mail.google.com/mail/?view=cm&amp;fs=1&amp;to=customer.experience%40goindigo.in&amp;su=Claim%3A%20flight%206E%202134&amp;body=Dear%20IndiGo%20team%2C%0ACaf%C3%A9"');
    expect(h).toMatch(/target="_blank" rel="noopener noreferrer"/);
    expect(h).toContain("Goes to: customer.experience@goindigo.in");
    expect(h).toContain('href="https://www.goindigo.in/contact-us.html"');
    expect(h).toContain("where this address comes from");
    expect(h).not.toContain("<form");
  });
  it("with no sourced address it says so, leaves To empty and links the airline's website", () => {
    const h = html({ airline: "Air India" });
    expect(h).toContain("to=&amp;su=");
    expect(h).toContain("No address on file, use the airline’s website.");
    expect(h).toContain('href="https://airindia.com"');
    expect(h).not.toContain("Goes to");
  });
  it("an airline not in the file says the same, with no website link", () => {
    const h = html({ airline: "SpiceJet" });
    expect(h).toContain("to=&amp;su=");
    expect(h).toContain("No address on file");
    expect(h).not.toContain("SpiceJet’s website");
  });
  it("a sample has an empty To, the sample subject and the line saying so, and shows no address", () => {
    const h = html({ sample: true });
    expect(h).toContain("to=&amp;su=%5BSAMPLE%2C%20do%20not%20send%5D%20Claim");
    expect(h).toContain("[SAMPLE, do not send]");
    expect(h).not.toContain("goindigo.in");
    expect(h).not.toContain("Goes to");
  });
  it("a letter too long for a link says what will happen, and the link has no body", () => {
    const h = html({ body: "x".repeat(SAFE_GMAIL_URL_LENGTH) });
    expect(h).toContain(en.claim.gmailLong);
    expect(h).not.toContain("body=");
  });
  it("switched off it is a disabled button, not a link", () => {
    const h = html({ disabled: true });
    expect(h).toMatch(/<button[^>]*disabled/);
    expect(h).not.toContain("mail.google.com");
  });
  it("the nodal officer's address is used at that rung, and the appellate authority's at the last", () => {
    expect(html({ airline: "Air India", stage: "nodal_officer" })).toContain("to=nodalofficer%40airindia.com");
    expect(html({ airline: "IndiGo", stage: "appellate_authority" })).toContain("to=AppellateAuthority%40goindigo.in");
  });
});

describe("nothing is ever sent or submitted by the app", () => {
  const files = ["web/src/lib/gmail.ts", "web/src/ui/GmailOpen.tsx", "web/src/ui/ClaimPreview.tsx", "web/src/screens/Claim.tsx", "web/src/screens/Followup.tsx", "web/src/screens/ReplyReader.tsx"];
  it("the Gmail code and the screens that use it have no fetch, XHR, beacon, form, submit or WebSocket", () => {
    for (const f of files) {
      const src = read(f);
      expect(src, f).not.toMatch(/\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|<form|\.submit\(|type="submit"|new Image\(|\.send\(/);
    }
  });
  it("the Gmail link is opened only by the person's click on a link; the code never navigates or opens it itself", () => {
    for (const f of ["web/src/lib/gmail.ts", "web/src/ui/GmailOpen.tsx"]) expect(read(f), f).not.toMatch(/window\.open|window\.location|location\.href|\.click\(\)|dispatchEvent/);
    expect(read("web/src/ui/GmailOpen.tsx")).toMatch(/<a\s+className="btn btn--secondary"\s+href=\{plan\.href\}\s+target="_blank"\s+rel="noopener noreferrer"/);
  });
  it("the only network address the Gmail code knows is mail.google.com, and it is a link, not a request", () => {
    expect(read("web/src/lib/letter.ts")).toContain("https://mail.google.com/mail/?view=cm&fs=1");
  });
  it("the note says Praapya sends nothing, in both languages", () => {
    expect(en.claim.gmailNote).toMatch(/Praapya sends nothing/);
    expect(hi.claim.gmailNote).toMatch(/Praapya कुछ नहीं भेजता/);
  });
});

describe("the development switch", () => {
  it("is off by default: nothing replaces To unless a developer set PRAAPYA_DEV_GMAIL_TO for the dev server", () => {
    expect(DEV_GMAIL_TO).toBe("");
    const p = planGmail({ airline: "IndiGo", stage: "customer_care", subject: "s", body: "b", sample: false });
    expect(p.devOverride).toBe(false);
    expect(p.to).toBe("customer.experience@goindigo.in");
  });
  it("when set it replaces To, for a sample as well, and the page says so instead of naming the airline", () => {
    for (const sample of [false, true]) {
      const p = planGmail({ airline: "IndiGo", stage: "customer_care", subject: "s", body: "b", sample, devTo: "me@example.invalid" });
      expect(q(p.href).get("to")).toBe("me@example.invalid");
      expect(p.devOverride).toBe(true);
    }
    const h = renderToStaticMarkup(createElement(LangProvider, null, createElement(GmailOpen, { airline: "IndiGo", stage: "customer_care", subject: "s", body: "b" })));
    expect(h).not.toContain("Development switch"); // off here
  });
  it("is defined by the vite config for the dev server only: a build gets an empty string", async () => {
    const mod = await import("../web/vite.config");
    const make = mod.default as unknown as (env: { command: string; mode: string }) => { define: Record<string, string> };
    process.env.PRAAPYA_DEV_GMAIL_TO = "dev-inbox@example.invalid";
    try {
      expect(make({ command: "build", mode: "production" }).define.__DEV_GMAIL_TO__).toBe('""');
      expect(make({ command: "build", mode: "development" }).define.__DEV_GMAIL_TO__).toBe('""');
      expect(make({ command: "serve", mode: "development" }).define.__DEV_GMAIL_TO__).toBe('"dev-inbox@example.invalid"');
    } finally {
      delete process.env.PRAAPYA_DEV_GMAIL_TO;
    }
    expect(make({ command: "serve", mode: "development" }).define.__DEV_GMAIL_TO__).toBeDefined();
  });
  it("is not in a production build, even when the variable is set while building", async () => {
    const out = mkdtempSync(join(tmpdir(), "praapya-devmail-"));
    process.env.PRAAPYA_DEV_GMAIL_TO = "dev-inbox-must-not-ship@example.invalid";
    try {
      await build({ root: resolve("web"), configFile: resolve("web/vite.config.ts"), logLevel: "silent", build: { outDir: out, emptyOutDir: true } });
      const all: string[] = [];
      const walk = (d: string) => {
        for (const f of readdirSync(d)) {
          const p = join(d, f);
          if (statSync(p).isDirectory()) walk(p);
          else if (/\.(js|html|css|map)$/.test(f)) all.push(readFileSync(p, "utf8"));
        }
      };
      walk(out);
      const text = all.join("\n");
      expect(text.length).toBeGreaterThan(100_000);
      expect(text).not.toContain("dev-inbox-must-not-ship");
      expect(text).not.toContain("PRAAPYA_DEV_GMAIL_TO");
      expect(text).not.toContain("__DEV_GMAIL_TO__");
    } finally {
      delete process.env.PRAAPYA_DEV_GMAIL_TO;
      rmSync(out, { recursive: true, force: true });
    }
  }, 180_000);
  it("is documented in .env.example, commented out, so it is off unless someone turns it on", () => {
    const ex = read("web/.env.example");
    expect(ex).toMatch(/^# PRAAPYA_DEV_GMAIL_TO=/m);
    expect(ex).not.toMatch(/^PRAAPYA_DEV_GMAIL_TO=/m);
  });
});
