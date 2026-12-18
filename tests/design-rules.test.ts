// The look the build holds to: square corners, no shadows, one 400 ms tear, and no motion for people who ask
// for less. These read the real stylesheets, so a rounded corner or a shadow added later fails here.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { notchPath } from "../web/src/lib/notch";

const SRC = "web/src";
const cssFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? cssFiles(join(dir, e.name)) : e.name.endsWith(".css") ? [join(dir, e.name)] : []));
const css = (f: string) => readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const files = cssFiles(SRC);

describe("square and flat", () => {
  it("the tokens have square corners and no shadows", () => {
    const t = css(join(SRC, "tokens.css"));
    for (const name of ["--radius", "--radius-lg", "--radius-xl", "--radius-pill"]) expect(t, name).toMatch(new RegExp(`${name}:\\s*0;`));
    for (const name of ["--shadow-card", "--shadow-soft"]) expect(t, name).toMatch(new RegExp(`${name}:\\s*none;`));
  });

  it("no stylesheet declares a shadow, and the only rounding left is a circle or a token", () => {
    for (const f of files) {
      const c = css(f);
      // A shadow token is fine: the tokens test above holds them at `none`.
      for (const m of c.matchAll(/(?<!-)box-shadow\s*:\s*([^;]+);/g)) {
        const v = m[1]!.trim();
        expect(v === "none" || /^var\(--shadow-[a-z]+\)$/.test(v), `${f}: box-shadow ${v}`).toBe(true);
      }
      expect(/text-shadow|drop-shadow/.test(c), `${f} has a text or drop shadow`).toBe(false);
      for (const m of c.matchAll(/border-radius\s*:\s*([^;]+);/g)) {
        const v = m[1]!.trim();
        const parts = v.match(/var\([^)]*\)|\S+/g) ?? [];
        expect(parts.every((p) => p === "0" || p === "50%" || /^var\(--radius[a-z-]*\)$/.test(p)), `${f}: border-radius ${v}`).toBe(true);
      }
    }
  });
});

describe("the tear", () => {
  const pass = css(join(SRC, "ui/pass.css"));

  it("is one 400 ms transform on a notched stub", () => {
    expect(pass).toMatch(/transition:\s*transform 400ms/);
    expect(pass).toMatch(/clip-path:\s*url\(#stub-notch-top\)/);
    expect(pass).toMatch(/clip-path:\s*url\(#stub-notch-left\)/);
    expect(pass).toMatch(/\.pass--torn \.pass__stub\s*\{[^}]*transform:/);
    // The card waits for the tear before it grows (Result.tsx), for as long as the transform runs.
    expect(readFileSync(join(SRC, "screens/Result.tsx"), "utf8")).toMatch(/flushSync\(\(\) => navigate\("\/card"\)\)\);\s*\}, 400\)/);
  });

  it("draws the notched edge as unit-square SVG paths that close", () => {
    for (const edge of ["top", "left"] as const) {
      const d = notchPath(edge, 12, 0.04);
      expect(d.startsWith("M0,0")).toBe(true);
      expect(d.endsWith("Z")).toBe(true);
      const nums = (d.match(/-?\d*\.?\d+/g) ?? []).map(Number);
      for (const n of nums) {
        expect(n).toBeGreaterThanOrEqual(0);
        expect(n).toBeLessThanOrEqual(1);
      }
      expect((d.match(new RegExp(edge === "top" ? "L[\\d.]+,0.04" : "L0.04,[\\d.]+", "g")) ?? []).length).toBe(12);
    }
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

  it("the page has no animation of its own except the board's flap and the row opening", () => {
    const names = new Set<string>();
    for (const f of files) for (const m of css(f).matchAll(/@keyframes\s+([\w-]+)/g)) names.add(m[1]!);
    expect([...names].sort()).toEqual(["flap", "tick"]);
  });
});
