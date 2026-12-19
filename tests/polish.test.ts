// Item 7, polish: a title per screen that follows the language, the page colour and icon matching the app, the
// share card (Open Graph), a branded not-found screen, the boards named with an aria-label, Hindi a size larger on
// a phone, and board tile text of at least 11 px. None of it touches a rule, an amount or a clause.

import { readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { KNOWN_PATHS, pageTitle } from "../web/src/lib/pageTitle";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

const read = (p: string) => readFileSync(p, "utf8");
const html = read("web/index.html");
const tokens = read("web/src/tokens.css");

describe("a title per screen", () => {
  it("every route the router has gets its own title, in both languages, and the titles differ", () => {
    for (const s of [en, hi]) {
      const titles = [...KNOWN_PATHS, "/days/delhi-fog-2025-12-31", "/nowhere"].map((p) => pageTitle(p, s));
      expect(new Set(titles.filter((t) => !t.includes(s.pageTitle.notFound))).size).toBe(KNOWN_PATHS.length);
      for (const t of titles) expect(t.trim().length).toBeGreaterThan(3);
    }
  });
  it("names the screen and the app, and follows the language", () => {
    expect(pageTitle("/how", en)).toBe("How Praapya decides · Praapya");
    expect(pageTitle("/how", hi)).toBe(`${hi.how.title} · Praapya`);
    expect(pageTitle("/result", en)).not.toBe(pageTitle("/result", hi));
    expect(pageTitle("/days/delhi-fog-2025-12-31", en)).toBe(`${en.days.title} · Praapya`);
    expect(pageTitle("/how/", en)).toBe(pageTitle("/how", en));
    expect(pageTitle("/nowhere", en)).toBe(`${en.pageTitle.notFound} · Praapya`);
  });
  it("the shell sets document.title when the path or the language changes", () => {
    const shell = read("web/src/ui/Shell.tsx");
    expect(shell).toMatch(/document\.title = pageTitle\(pathname, s\)/);
    expect(shell).toMatch(/\[pathname, s\]/);
  });
  it("KNOWN_PATHS is the router's paths (and the router's last route is the not-found screen)", () => {
    const app = read("web/src/App.tsx");
    const routes = [...app.matchAll(/<Route\s+path="([^"]+)"/g)].map((m) => m[1]!).filter((p) => p !== "*" && !p.includes(":"));
    expect([...KNOWN_PATHS].sort()).toEqual(routes.sort());
    expect(app).toMatch(/<Route path="\*" element=\{<NotFound \/>\} \/>/);
  });
});

describe("page colour, icon and share card", () => {
  it("the theme colour is the page colour", () => {
    const paper = tokens.match(/--paper:\s*(#[0-9a-fA-F]{6})/)![1]!.toLowerCase();
    expect(html.match(/name="theme-color" content="(#[0-9a-fA-F]{6})"/)![1]!.toLowerCase()).toBe(paper);
  });
  it("the icon is the logo mark in the app's orange and ink", () => {
    expect(html).toMatch(/rel="icon" type="image\/svg\+xml" href="\/favicon\.svg"/);
    const svg = read("web/public/favicon.svg").toLowerCase();
    expect(svg).toContain(tokens.match(/--sodium:\s*(#[0-9a-fA-F]{6})/)![1]!.toLowerCase());
    expect(svg).toContain(tokens.match(/--night:\s*(#[0-9a-fA-F]{6})/)![1]!.toLowerCase());
  });
  it("has an Open Graph title, description and image, and the image is a real 1200 x 630 PNG", () => {
    for (const p of ["og:title", "og:description", "og:image", "og:image:alt"]) expect(html).toContain(`property="${p}"`);
    // The address is filled in at build time (web/site-origin.ts, tests/site-origin.test.ts), so a link preview can load it.
    expect(html).toContain('content="%PRAAPYA_SITE_ORIGIN%/og.png"');
    const png = readFileSync("web/public/og.png");
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);
    expect(statSync("web/public/og.png").size).toBeLessThan(600_000);
  });
  it("the share card says nothing the app does not (no amount, no promise)", () => {
    const text = (html.match(/property="og:(?:title|description)" content="[^"]*"/g) ?? []).join(" ");
    expect(text).not.toMatch(/₹|\brs\b|\bINR\b|guarantee|will get/i);
  });
});

describe("the not-found screen", () => {
  it("is branded: the board, a heading and the way back, in both languages", () => {
    const src = read("web/src/screens/NotFound.tsx");
    expect(src).toContain("<Board");
    expect(src).toContain("s.notFound.title");
    expect(src).toContain('to="/"');
    for (const s of [en, hi]) for (const k of ["title", "body", "home"] as const) expect(s.notFound[k].length).toBeGreaterThan(5);
  });
});

describe("boards are named for a screen reader, the tiles are not", () => {
  it("a board is one image with an aria-label, and its tiles are aria-hidden", () => {
    const board = read("web/src/ui/Board.tsx");
    expect(board).toMatch(/role="img" aria-label=\{spoken\}/);
    expect(board).toMatch(/className="board__rows" aria-hidden="true"/);
    const dep = read("web/src/ui/Departures.tsx");
    expect(dep).toMatch(/role="img" aria-label=\{/);
    expect(dep).toMatch(/className="frow__cells" aria-hidden="true"/);
  });
  it("the design audit checks it", () => {
    expect(read("scripts/design-audit.mjs")).toContain("[role=\"img\"][aria-label]");
  });
});

describe("Hindi on a phone, and tile text", () => {
  it("Hindi navigation and buttons are one size larger at 480 px and below", () => {
    const css = read("web/src/ui/ui.css");
    const block = css.match(/@media \(max-width: 480px\) \{\s*html\[lang="hi"\] \.top__link[^}]*\}/)![0];
    for (const sel of ['.top__link', '.lang-switch__opt', '.btn']) expect(block).toContain(`html[lang="hi"] ${sel}`);
    expect(block).toContain("font-size: var(--t-lead)");
    expect(tokens).toMatch(/--t-lead:\s*17px/);
    expect(tokens).toMatch(/--t-body:\s*15px/);
  });
  it("the audit holds board tile text to 11 px", () => {
    expect(read("scripts/design-audit.mjs")).toMatch(/minTileText: 11/);
  });
});
