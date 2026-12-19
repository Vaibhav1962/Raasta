import { describe, expect, it } from "vitest";
import { defaultRules } from "../rules";
import { buildCard } from "../web/src/lib/card";
import { chunkForSpeech, createBrowserSpeech, speechLines, type SynthLike, type UtteranceLike } from "../web/src/lib/speech";
import { cancellation, run } from "./helpers";

type Voice = { lang: string; name: string };

/** A stand-in for window.speechSynthesis that records what it was asked to say. */
function fakeSynth(voices: Voice[], opts: { loadLater?: Voice[]; fail?: string } = {}) {
  const spoken: UtteranceLike[] = [];
  const listeners: (() => void)[] = [];
  let current = voices;
  let cancelled = 0;
  const synth: SynthLike = {
    getVoices: () => current,
    speak(u) {
      spoken.push(u);
      queueMicrotask(() => (opts.fail ? u.onerror?.({ error: opts.fail }) : u.onend?.()));
    },
    cancel() {
      cancelled += 1;
    },
    addEventListener: (_t, fn) => listeners.push(fn),
    removeEventListener: (_t, fn) => listeners.splice(listeners.indexOf(fn), 1),
  };
  if (opts.loadLater) setTimeout(() => { current = opts.loadLater!; listeners.slice().forEach((f) => f()); }, 5);
  return { synth, spoken, get cancelled() { return cancelled; } };
}

class FakeUtterance implements UtteranceLike {
  lang = "";
  rate = 1;
  voice: Voice | null = null;
  onend: UtteranceLike["onend"] = null;
  onerror: UtteranceLike["onerror"] = null;
  constructor(public text: string) {}
}

const HINDI: Voice = { lang: "hi-IN", name: "Microsoft Hemant - Hindi (India)" };
const ENGLISH: Voice = { lang: "en-IN", name: "Microsoft Heera - English (India)" };

describe("is Hindi available on this device?", () => {
  it("yes when a hi-IN voice is installed", async () => {
    const f = fakeSynth([ENGLISH, HINDI]);
    expect(await createBrowserSpeech(f.synth, FakeUtterance).availability()).toEqual({ available: true });
  });

  it("no Hindi voice: says so, with the reason", async () => {
    const f = fakeSynth([ENGLISH]);
    expect(await createBrowserSpeech(f.synth, FakeUtterance, 20).availability()).toEqual({ available: false, reason: "no_hindi_voice" });
  });

  it("a browser with no speech at all: unsupported", async () => {
    expect(await createBrowserSpeech(undefined, undefined).availability()).toEqual({ available: false, reason: "unsupported" });
  });

  it("waits for the browser to load its voices, then finds Hindi", async () => {
    const f = fakeSynth([], { loadLater: [HINDI] });
    expect(await createBrowserSpeech(f.synth, FakeUtterance, 500).availability()).toEqual({ available: true });
  });

  it("gives up waiting if no voices ever load", async () => {
    const f = fakeSynth([]);
    expect(await createBrowserSpeech(f.synth, FakeUtterance, 20).availability()).toMatchObject({ available: false, reason: "no_hindi_voice" });
  });

  it("matches hi, hi-IN and hi_IN", async () => {
    for (const lang of ["hi", "hi-IN", "hi_IN"]) {
      const f = fakeSynth([{ lang, name: "x" }]);
      expect((await createBrowserSpeech(f.synth, FakeUtterance).availability()).available, lang).toBe(true);
    }
    const f = fakeSynth([{ lang: "hu-HU", name: "Hungarian" }]);
    expect((await createBrowserSpeech(f.synth, FakeUtterance, 10).availability()).available).toBe(false);
  });
});

describe("speaking", () => {
  it("says each line in order, in hi-IN, with the Hindi voice", async () => {
    const f = fakeSynth([ENGLISH, HINDI]);
    await createBrowserSpeech(f.synth, FakeUtterance).speak(["पहली पंक्ति।", "दूसरी पंक्ति।"]);
    expect(f.spoken.map((u) => u.text)).toEqual(["पहली पंक्ति।", "दूसरी पंक्ति।"]);
    expect(f.spoken.every((u) => u.lang === "hi-IN" && u.voice === HINDI)).toBe(true);
  });

  it("refuses to speak when there is no Hindi voice, instead of reading Hindi in an English voice", async () => {
    const f = fakeSynth([ENGLISH]);
    await expect(createBrowserSpeech(f.synth, FakeUtterance, 10).speak(["x"])).rejects.toThrow(/no Hindi voice/);
    expect(f.spoken).toEqual([]);
  });

  it("a speech error rejects", async () => {
    const f = fakeSynth([HINDI], { fail: "synthesis-failed" });
    await expect(createBrowserSpeech(f.synth, FakeUtterance).speak(["x"])).rejects.toThrow("synthesis-failed");
  });

  it("stop cancels the browser and ends the queue without an error", async () => {
    const f = fakeSynth([HINDI]);
    const sp = createBrowserSpeech(f.synth, FakeUtterance);
    const done = sp.speak(["एक।", "दो।", "तीन।"]);
    sp.stop();
    await expect(done).resolves.toBeUndefined();
    expect(f.cancelled).toBe(1);
    expect(f.spoken.length).toBeLessThan(3);
  });

  it("a cancelled utterance is not an error", async () => {
    const f = fakeSynth([HINDI], { fail: "canceled" });
    await expect(createBrowserSpeech(f.synth, FakeUtterance).speak(["x"])).resolves.toBeUndefined();
  });

  it("is a provider other code can replace: id, availability, speak, stop", () => {
    const p = createBrowserSpeech(undefined, undefined);
    expect(p.id).toBe("browser");
    expect(Object.keys(p).sort()).toEqual(["availability", "id", "speak", "stop"]);
  });
});

describe("what is said", () => {
  const card = buildCard(run(cancellation({ noticeMin: 200, blockMin: 170, reason: "operational reasons" })), "6E 2134", defaultRules);
  const lines = speechLines(card);

  it("is the Hindi of the card, in order, with rupees said as words", () => {
    expect(lines[0]).toBe("मेरी उड़ान 6E 2134 24 घंटे से कम सूचना पर रद्द की गई।");
    expect(lines).toContain("10000 रुपये तक");
    expect(lines.join(" ")).not.toContain("₹");
  });

  it("never includes the English or the clause quote", () => {
    for (const l of lines) expect(l).toMatch(/[ऀ-ॿ]|^\d/);
    expect(lines.join(" ")).not.toMatch(/INR|Please give me|DGCA/);
  });

  it("includes the conditions, each once and as its own line, straight after what happened", () => {
    const conditions = lines.filter((l) => l.includes("यह लागू है,"));
    expect(conditions.length).toBe(card.conditions.length);
    expect(new Set(conditions).size).toBe(conditions.length);
    expect(lines[1]).toBe(card.conditions[0]!.items.hi); // what it covers, then the condition: two short lines
    expect(lines.indexOf(conditions[0]!)).toBe(2);
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(100); // the audio service's own cap
  });

  it("an exact amount is spoken as that amount", () => {
    const c = buildCard(run(cancellation({ noticeMin: 200, blockMin: 170, reason: "operational reasons", fare: 6850 })), "6E 2134", defaultRules);
    expect(speechLines(c)).toContain("6850 रुपये");
  });
});

describe("long lines are cut at a sentence end", () => {
  it("leaves a short line whole", () => {
    expect(chunkForSpeech("छोटा वाक्य।")).toEqual(["छोटा वाक्य।"]);
  });

  it("cuts a long one between sentences, never mid-sentence", () => {
    const s = "यह पहला वाक्य है और यह काफ़ी लंबा है। यह दूसरा वाक्य है और यह भी लंबा है। यह तीसरा है।";
    const parts = chunkForSpeech(s, 45);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.join(" ")).toBe(s);
    for (const p of parts) expect(p.endsWith("।")).toBe(true);
  });
});
