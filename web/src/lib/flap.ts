// Split-flap timing, as pure functions. A flap does not jump from one letter to the next: each position
// steps through the alphabet between the old letter and the new one, and positions start one after another.
// With the numbers below, ON TIME to CANCELLED (9 positions) takes 1.2 seconds in all.

export const STAGGER_MS = 60; // each position starts this long after the one before it
export const FRAMES = 10; // letters shown on the way, the old one first and the new one last
export const FRAME_MS = 80; // how long each is shown

const LATIN = " ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

const segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter("en", { granularity: "grapheme" }) : null;
export const graphemes = (text: string): string[] => (segmenter ? Array.from(segmenter.segment(text), (x) => x.segment) : Array.from(text));

/**
 * What gets one tile. Latin letters, digits and signs get one tile each. A Devanagari word gets ONE tile for the
 * whole word, because its letters join (the र्त in शर्त, the द्द in रद्द) and a tile of its own would pull the
 * conjunct apart. Spaces stay as single units.
 */
const DEV_WORD = /[\u0900-\u097F\u200C\u200D]+/gu;
export const isWordUnit = (u: string): boolean => /[\u0900-\u097F]/u.test(u);
export function units(text: string): string[] {
  const out: string[] = [];
  let at = 0;
  for (const m of text.matchAll(DEV_WORD)) {
    if (m.index! > at) out.push(...graphemes(text.slice(at, m.index)));
    out.push(m[0]);
    at = m.index! + m[0].length;
  }
  if (at < text.length) out.push(...graphemes(text.slice(at)));
  return out;
}

/** How long a flip from `from` to `to` takes, from the first position starting to the last one settling. */
export function flipDuration(from: string[], to: string[]): number {
  const n = Math.max(from.length, to.length);
  return Math.max(0, n - 1) * STAGGER_MS + (FRAMES - 1) * FRAME_MS;
}

/** The characters showing `t` milliseconds after the flip starts. Same length in and out, padded with spaces. */
export function flapAt(from: string[], to: string[], t: number): string[] {
  const n = Math.max(from.length, to.length);
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const a = from[i] ?? " ";
    const b = to[i] ?? " ";
    const k = Math.floor((t - i * STAGGER_MS) / FRAME_MS);
    if (a === b || t < i * STAGGER_MS) out.push(a);
    else if (k >= FRAMES - 1) out.push(b);
    else if (isWordUnit(a) || isWordUnit(b)) {
      // A whole word on one tile: it does not spell its way through letters, it swaps once, half way through.
      out.push(k < (FRAMES - 1) / 2 ? a : b);
    } else {
      const alphabet = LATIN;
      const ia = Math.max(0, alphabet.indexOf(a));
      const ib = Math.max(0, alphabet.indexOf(b));
      const dist = (ib - ia + alphabet.length) % alphabet.length;
      // Walk the alphabet from the old letter toward the new one, so the letters on the way are real letters.
      out.push(alphabet[(ia + Math.round((k / (FRAMES - 1)) * dist)) % alphabet.length]!);
    }
  }
  return out;
}

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
