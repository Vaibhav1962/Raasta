// The look the build holds to: rounded corners and soft shadows that come from the tokens, one 400 ms tear, an
// opening scene that plays once and can be skipped, and no motion for people who ask for less. These read the real
// stylesheets, so a stray shadow or a sharp new corner added later fails here.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

const SRC = "web/src";
const cssFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? cssFiles(join(dir, e.name)) : e.name.endsWith(".css") ? [join(dir, e.name)] : []));
const css = (f: string) => readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
// The landing intro's stylesheet is the finished animation, copied unchanged from design/praapya-landing-intro.html
// (see "the landing intro" below), so it keeps the file's own shadow and corners.
const files = cssFiles(SRC).filter((f) => !f.endsWith("intro.css"));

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
    for (const f of cssFiles(SRC)) for (const m of css(f).matchAll(/@keyframes\s+([\w-]+)/g)) names.add(m[1]!);
    expect([...names].sort()).toEqual(["flap", "icam", "icap", "iflip1", "iflip2", "iout", "parm", "pdash", "pdust", "plamp", "ppitch", "prun", "pshd", "pspd", "tick"]);
  });
});

describe("the landing intro", () => {
  const intro = readFileSync(join(SRC, "ui/Intro.tsx"), "utf8");
  const scene = readFileSync(join(SRC, "ui/introScene.ts"), "utf8").replace(/\r\n/g, "\n");
  const mine = readFileSync(join(SRC, "ui/intro.css"), "utf8");
  const reference = readFileSync("design/praapya-landing-intro.html", "utf8").replace(/\r\n/g, "\n");
  const squash = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ").trim();

  it("its CSS is the reference file's own, apart from the two named edits", () => {
    const ref = reference.match(/<style>([\s\S]*?)<\/style>/)![1]!.replace("body{margin:0;background:#F6F2EA;font-family:Inter,sans-serif}", "");
    const expected = squash(ref.replaceAll("Inter,Mukta,sans-serif", "var(--font-body)").replace(".root.hi .icap", 'html[lang="hi"] .icap'));
    const tail = "/* ---- this app, not the file";
    const body = squash(mine.slice(0, mine.indexOf(tail)));
    expect(body).toBe(expected);
    expect(squash(mine.slice(mine.indexOf(tail)))).toBe(".intro{font-variant-numeric:normal;line-height:normal}".replace(/\s+/g, " "));
  });

  it("every animation lasts 6.6 s and the overlay is fixed over the page at z-index 9999", () => {
    expect(mine).toMatch(/\.intro\{position:fixed;z-index:9999;inset:0;/);
    const durations = [...mine.matchAll(/animation:\s*(\w+) ([\d.]+m?s)/g)].filter((m) => ["iout", "prun", "ppitch", "pdash", "pspd", "parm", "pshd", "pdust", "iflip1", "iflip2", "icap", "icam"].includes(m[1]!));
    expect(durations.length).toBeGreaterThanOrEqual(12);
    for (const m of durations) expect(m[2], m[1]).toBe("6.6s");
  });

  it("its scene is the reference file's own SVG", () => {
    const ref = reference.replace(/\r\n/g, "\n").match(/(<svg class="iscene".*?<\/svg>)/s)![1]!;
    const mineSvg = scene.match(/`([\s\S]*)`/)![1]!;
    expect(mineSvg).toBe(ref);
  });

  it("is not rendered for reduced motion, removes itself on iout or after 7 s, and can be skipped", () => {
    expect(intro).toMatch(/!prefersReducedMotion\(\)/);
    expect(mine).toMatch(/@media \(prefers-reduced-motion:reduce\)\{\.intro\{display:none\}\}/);
    expect(intro).toMatch(/e\.animationName === "iout"/);
    expect(intro).toMatch(/FALLBACK_MS = 7000/);
    expect(intro).toMatch(/id="intro-skip" onClick=\{onDone\}/);
  });

  it("plays on the landing route only, once per session (sessionStorage, never localStorage), and at twice the file's speed", () => {
    const start = readFileSync(join(SRC, "screens/Start.tsx"), "utf8");
    expect(start).toMatch(/useLocation\(\)\.pathname === "\/"/);
    expect(start).toMatch(/\{intro && onLanding && <Intro/);
    expect(intro).toMatch(/sessionStorage\.getItem\(SEEN_KEY\) === "1"/);
    expect(intro).toMatch(/sessionStorage\.setItem\(SEEN_KEY, "1"\)/);
    expect(intro).not.toMatch(/localStorage/);
    expect(intro).toMatch(/INTRO_RATE = 2/);
    expect(intro).toMatch(/a\.playbackRate = INTRO_RATE/);
    expect(mine).toContain("6.6s"); // the file's own timings are untouched: the speed-up is in the browser's animation API
  });

  it("its only text is the app's strings, in both languages, and the scene has none", () => {
    expect(scene).not.toMatch(/<text|<tspan/);
    for (const key of ["flight", "onTime", "cancelled", "skip", "caption", "label"]) {
      expect(intro).toMatch(new RegExp(`t\\.${key}\\b`));
    }
    expect(Object.keys(hi.start.intro).sort()).toEqual(Object.keys(en.start.intro).sort());
  });
});
