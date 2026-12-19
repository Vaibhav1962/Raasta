// The look the build holds to: rounded corners and soft shadows that come from the tokens, one 400 ms tear, an
// opening scene that plays once and can be skipped, and no motion for people who ask for less. These read the real
// stylesheets, so a stray shadow or a sharp new corner added later fails here.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = "web/src";
const cssFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? cssFiles(join(dir, e.name)) : e.name.endsWith(".css") ? [join(dir, e.name)] : []));
const css = (f: string) => readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const files = cssFiles(SRC);

describe("rounded and soft", () => {
  it("the tokens round the corners and define the two shadows", () => {
    const t = css(join(SRC, "tokens.css"));
    for (const name of ["--radius", "--radius-lg", "--radius-xl"]) expect(t, name).toMatch(new RegExp(`${name}:\\s*\\d+px;`));
    expect(t).toMatch(/--radius-pill:\s*999px;/);
    for (const name of ["--shadow-card", "--shadow-soft"]) expect(t, name).toMatch(new RegExp(`${name}:\\s*0 1px 2px`));
  });

  it("a shadow is a token, none, a ring or an inset; nothing casts a text or drop shadow", () => {
    for (const f of files) {
      const c = css(f);
      for (const m of c.matchAll(/(?<!-)box-shadow\s*:\s*([^;]+);/g)) {
        const v = m[1]!.trim();
        expect(v === "none" || /^var\(--shadow-[a-z]+\)$/.test(v) || /^inset /.test(v) || /^0 0 0 \dpx /.test(v), `${f}: box-shadow ${v}`).toBe(true);
      }
      expect(/text-shadow|drop-shadow/.test(c), `${f} has a text or drop shadow`).toBe(false);
    }
  });

  it("a corner is a token, a circle, a pill or at most 28 px", () => {
    for (const f of files) {
      for (const m of css(f).matchAll(/border-radius\s*:\s*([^;]+);/g)) {
        const parts = m[1]!.trim().match(/var\([^)]*\)|\S+/g) ?? [];
        const ok = parts.every((p) => p === "0" || p === "50%" || /^var\(--radius[a-z-]*\)$/.test(p) || (/^\d+px$/.test(p) && parseInt(p, 10) <= 28) || p === "999px");
        expect(ok, `${f}: border-radius ${m[1]}`).toBe(true);
      }
    }
  });
});

describe("the tear", () => {
  const pass = css(join(SRC, "ui/pass.css"));

  it("is one 400 ms transform on a stub with round notches", () => {
    expect(pass).toMatch(/transition:\s*transform 400ms/);
    expect(pass).toMatch(/\.pass__stub::before,\s*\.pass__stub::after\s*\{[^}]*border-radius:\s*50%/);
    expect(pass).toMatch(/\.pass--torn \.pass__stub\s*\{[^}]*transform:/);
    // The card waits for the tear before it grows (Result.tsx), for as long as the transform runs.
    expect(readFileSync(join(SRC, "screens/Result.tsx"), "utf8")).toMatch(/flushSync\(\(\) => navigate\("\/card"\)\)\);\s*\}, 400\)/);
  });

  it("the card carries the same view-transition name as the stub, so one grows into the other", () => {
    expect(css(join(SRC, "screens/card.css"))).toMatch(/\.card\s*\{[^}]*view-transition-name:\s*stub/);
    expect(pass).toMatch(/view-transition-name:\s*stub/);
  });
});

describe("motion", () => {
  it("reduced motion turns every animation and transition off", () => {
    expect(css(join(SRC, "base.css"))).toMatch(/prefers-reduced-motion:\s*reduce\)[\s\S]*animation:\s*none !important[\s\S]*transition:\s*none !important/);
  });

  it("the page has no animation of its own except the board's flap and the opening scene", () => {
    const names = new Set<string>();
    for (const f of files) for (const m of css(f).matchAll(/@keyframes\s+([\w-]+)/g)) names.add(m[1]!);
    expect([...names].sort()).toEqual(["flap", "intro-bad", "intro-barrier", "intro-ok", "intro-taxi", "tick"]);
  });
});

describe("the opening scene", () => {
  const intro = readFileSync(join(SRC, "ui/Intro.tsx"), "utf8");

  it("plays once a visit, never for reduced motion, and has a skip button", () => {
    expect(intro).toMatch(/sessionStorage\.getItem\(KEY\) !== "seen"/);
    expect(intro).toMatch(/prefersReducedMotion\(\)\) return false/);
    expect(intro).toMatch(/className="intro__skip"/);
  });

  it("is hidden from a screen reader apart from one sentence", () => {
    expect(intro).toMatch(/aria-label=\{i\.label\}/);
    expect(intro).toMatch(/className="intro__stage" aria-hidden="true"/);
  });
});
