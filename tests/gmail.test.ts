// "Open in Gmail": a compose link with the address, subject and letter URL-encoded. Opening it sends nothing.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { defaultRules } from "../rules";
import { formToFacts } from "../web/src/lib/form";
import { chooseLetter, gmailHref, letterSubject, mailtoHref, type LetterInput } from "../web/src/lib/letter";
import type { runMessage } from "../web/src/lib/pipeline";
import { buildFollowUp, CASE_ORDER, followUpSubject, MAX_LETTER } from "../web/src/lib/replyReader";
import { runSample, sampleList } from "../web/src/lib/samples";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

const today = { y: 2026, m: 12, d: 17 };
const ADDRESS = "care@example.invalid"; // invented

function inputFrom(r: ReturnType<typeof runMessage>): LetterInput {
  if (r.decision.status !== "ok") throw new Error("rejected");
  return { outcome: r.decision, facts: formToFacts(r.form), rules: defaultRules, airline: "IndiGo", from: r.form.from, to: r.form.to, name: "A Passenger" };
}
const input = () => inputFrom(runSample(sampleList()[0]!, today));

const parse = (href: string) => {
  const u = new URL(href);
  return { u, q: u.searchParams };
};

describe("gmailHref", () => {
  it("is the Gmail compose address with view=cm, fs=1, to, su and body in that order", () => {
    const href = gmailHref(ADDRESS, "Claim: flight 6E 2134", "Hello");
    expect(href).toBe("https://mail.google.com/mail/?view=cm&fs=1&to=care%40example.invalid&su=Claim%3A%20flight%206E%202134&body=Hello");
    const { u, q } = parse(href);
    expect(u.origin).toBe("https://mail.google.com");
    expect(u.pathname).toBe("/mail/");
    expect([...q.keys()]).toEqual(["view", "fs", "to", "su", "body"]);
    expect(q.get("view")).toBe("cm");
    expect(q.get("fs")).toBe("1");
  });

  it("leaves the recipient empty when the address is not known", () => {
    const { q } = parse(gmailHref(null, "s", "b"));
    expect(q.get("to")).toBe("");
    expect(q.get("su")).toBe("s");
    expect(q.get("body")).toBe("b");
  });

  it("encodes the body: characters that would break a link cannot appear raw", () => {
    const body = "Line one & two\nLine three = 100% #1? +plus, \"quoted\" <b>x</b>\r\nEnd";
    const href = gmailHref(ADDRESS, "a&b=c#d", body);
    const raw = href.split("&body=")[1]!;
    expect(raw).not.toMatch(/[\s&#?=<>"+]/);
    expect(raw).toContain("%26"); // &
    expect(raw).toContain("%0A"); // a new line
    expect(raw).toContain("%25"); // %
    expect(raw).toContain("%23"); // #
    expect(raw).toContain("%2B"); // +
    const { q } = parse(href);
    expect(q.get("body")).toBe(body.replace(/\r\n/g, "\n"));
    expect(q.get("su")).toBe("a&b=c#d");
    expect([...q.keys()]).toEqual(["view", "fs", "to", "su", "body"]); // nothing smuggled in as another parameter
  });

  it("an injected parameter in the subject or address stays inside its own value", () => {
    const { q } = parse(gmailHref("x@y.invalid&bcc=z@y.invalid", "s&cc=z", "b"));
    expect(q.get("to")).toBe("x@y.invalid&bcc=z@y.invalid");
    expect(q.get("su")).toBe("s&cc=z");
    expect(q.has("bcc")).toBe(false);
    expect(q.has("cc")).toBe(false);
  });
});

describe("the claim letter in Gmail", () => {
  it("carries the same letter as the mailto link, under 900 characters, with Rs. and no rupee sign", () => {
    const i = input();
    const chosen = chooseLetter(i);
    expect(chosen.check.ok).toBe(true);
    expect(chosen.text.length).toBeLessThan(900);
    const href = gmailHref(ADDRESS, letterSubject(i), chosen.text);
    const { q } = parse(href);
    expect(q.get("to")).toBe(ADDRESS);
    expect(q.get("su")).toBe("Claim: flight 6E 2134, 18 December 2026");
    expect(q.get("body")).toBe(chosen.text);
    expect(q.get("body")).toContain("Rs. 10,000");
    expect(href).not.toContain("%E2%82%B9"); // no ₹
    // the mailto link decodes to the same letter, apart from its CRLF line breaks
    const mail = decodeURIComponent(mailtoHref(ADDRESS, letterSubject(i), chosen.text).split("body=")[1]!);
    expect(mail.replace(/\r\n/g, "\n")).toBe(q.get("body"));
  });

  it("is within the length a mail link is safe at, as the mailto link is", () => {
    const i = input();
    const chosen = chooseLetter(i);
    expect(gmailHref(ADDRESS, letterSubject(i), chosen.text).length).toBeLessThan(2400);
  });
});

describe("the reply-reader letter in Gmail", () => {
  it("every case alone and all together: 899 characters or fewer, Rs. only, body encoded and decoded back exactly", () => {
    const i = input();
    const ctx = { input: i, next: "nodal_officer" as const, docs: ["boarding pass" as const, "bank details" as const] };
    for (const ids of [...CASE_ORDER.map((c) => [c]), [...CASE_ORDER]]) {
      const f = buildFollowUp(ids, ctx);
      expect(f.check.ok).toBe(true);
      expect(f.text.length).toBeLessThanOrEqual(MAX_LETTER);
      expect(f.text).not.toContain("₹");
      const href = gmailHref(ADDRESS, followUpSubject(i), f.text);
      const { q } = parse(href);
      expect(q.get("body")).toBe(f.text);
      expect(q.get("su")).toBe(followUpSubject(i));
      expect(href.split("&body=")[1]!).not.toMatch(/[\s&#?=<>"]/);
    }
  });
});

describe("the button", () => {
  it("has a label in English and Hindi, and a note that the app sends nothing", () => {
    expect(en.claim.gmail).toBe("Open in Gmail");
    expect(hi.claim.gmail.length).toBeGreaterThan(0);
    expect(en.claim.gmailNote).toMatch(/sends nothing/);
    expect(hi.claim.gmailNote.length).toBeGreaterThan(0);
  });

  it("is a link that opens in a new tab, from every screen that has a letter, and never navigates, submits or fetches (tests/gmail-open.test.ts holds the rest)", () => {
    for (const file of ["web/src/screens/Claim.tsx", "web/src/screens/ReplyReader.tsx", "web/src/screens/Followup.tsx", "web/src/ui/ClaimPreview.tsx"]) {
      const src = readFileSync(file, "utf8");
      expect(src, file).toContain("<GmailOpen");
      expect(src, file).not.toMatch(/gmailHref|fetch\(|XMLHttpRequest|sendBeacon/);
    }
    const ui = readFileSync("web/src/ui/GmailOpen.tsx", "utf8");
    expect(ui).toMatch(/target="_blank"\s+rel="noopener noreferrer"/);
  });
});
