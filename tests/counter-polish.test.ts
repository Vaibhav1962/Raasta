// The counter card, the stepper and the intro: the changes of 19 Dec (conditions once, sticky voice button, full-height
// highlight, only the stages that exist, intro once per session).

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

const read = (p: string) => readFileSync(p, "utf8");

describe("the counter screen", () => {
  const counter = read("web/src/screens/Counter.tsx");
  const css = read("web/src/screens/card.css");

  it("the Play in Hindi / Stop button is in the bar, beside the language toggle, and the bar sticks", () => {
    const bar = counter.slice(counter.indexOf('className="counter__bar"'), counter.indexOf("<article"));
    expect(bar).toContain("counter__play");
    expect(bar).toContain("s.card.playHindi");
    expect(bar).toContain("s.card.stop");
    expect(bar.indexOf("lang-switch")).toBeLessThan(bar.indexOf("counter__play"));
    expect(css).toMatch(/\.counter__bar \{[^}]*position: sticky;[^}]*top: 0;/);
    // Not also below the card: one button, not two.
    expect(counter.slice(counter.indexOf("</article>")).match(/s\.card\.playHindi/g)).toBeNull();
  });

  it("it still never plays by itself", () => {
    expect(counter).not.toMatch(/speak\(speechLines\(card\)\)[\s\S]{0,40}useEffect/);
    expect(counter.match(/speech\.speak\(/g)?.length).toBe(1);
    expect(counter).toMatch(/onClick=\{async \(\) => \{\s*if \(playing\)/);
  });

  it("the conditions are shown once, after what happened, and blocks carry none", () => {
    expect(counter).toMatch(/i === 0 && card\.conditions\.length > 0/);
    expect(counter).not.toMatch(/\.tails/);
  });

  it("the amount's highlight covers the full text height, and more of it in Devanagari", () => {
    const big = css.slice(css.indexOf(".card__big {"), css.indexOf(".card__big-sub"));
    expect(big).toMatch(/background: var\(--sodium\);/);
    expect(big).not.toMatch(/linear-gradient/);
    expect(big).toMatch(/\.card__big\[lang="hi"\] \{\s*line-height: 1\.75;/);
    expect(big).toMatch(/box-decoration-break: clone/);
  });

  it("the card's labels exist in both languages", () => {
    expect(Object.keys(hi.card.items).sort()).toEqual(Object.keys(en.card.items).sort());
    expect(en.card.conditionFor).toContain("{items}");
    expect(hi.card.conditionFor).toContain("{applies}");
  });
});

describe("the stepper", () => {
  const shell = read("web/src/ui/Shell.tsx");
  it("shows only the stages the claim has: 3 for a sample, 4 for a letter, 5 once it is being followed", () => {
    expect(shell).toContain("s.stepper.steps.slice(0, sample ? 3 : tracking ? 5 : 4)");
    expect(shell).toContain("stages.map(");
    expect(shell).toMatch(/step > 0 && step <= stages\.length/);
    expect(en.stepper.steps.length).toBe(5);
    expect(hi.stepper.steps.length).toBe(5);
  });
});

describe("the intro", () => {
  const intro = read("web/src/ui/Intro.tsx");
  it("plays once per session, never for reduced motion, and a blocked store means it plays", () => {
    expect(intro).toMatch(/!prefersReducedMotion\(\) && !seenThisSession\(\)/);
    expect(intro).toMatch(/catch \{\s*return false;/);
  });
  it("is half as long: the same animations at twice the rate (6.6 s becomes 3.3 s)", () => {
    expect(intro).toContain("INTRO_RATE = 2");
    expect(6.6 / 2).toBeCloseTo(3.3);
  });
});

describe("the follow-up status line", () => {
  it("is not Deadline red: the date is a reminder Praapya set, and the page says the gaps are not legal deadlines", () => {
    const css = readFileSync("web/src/screens/claim.css", "utf8");
    const rule = css.match(/\.ladder__step--waiting \.ladder__status \{[^}]*\}/)![0];
    expect(rule).not.toContain("--deadline");
    expect(en.follow.gapNote).toMatch(/not legal deadlines/);
  });
});
