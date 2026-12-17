// "Play in Hindi" for the counter card. The card talks to a SpeechProvider, not to the browser, so the
// browser's own voice can be swapped for Polly later: a Polly provider would fetch the cached audio for
// the card and play it, and implement this same interface. Nothing else in the app changes.

import type { CardModel } from "./card";

export interface SpeechAvailability {
  available: boolean;
  /** Why not: this browser cannot speak at all, or it has no Hindi voice installed. */
  reason?: "unsupported" | "no_hindi_voice";
}

export interface SpeechProvider {
  readonly id: string;
  /** Whether Hindi can be spoken here. May wait briefly while the browser loads its voices. */
  availability(): Promise<SpeechAvailability>;
  /** Speaks the lines in order. Resolves when the last one ends, rejects on an error, and resolves early if stop() is called. */
  speak(lines: string[]): Promise<void>;
  stop(): void;
}

// ---- what is said --------------------------------------------------------------------------------

/**
 * The Hindi lines of the card, in reading order, shaped for a voice: "₹10,000 तक" is said as
 * "10000 रुपये तक". English lines, the clause quote and its citation are on the card but are not spoken.
 */
export function speechLines(card: CardModel): string[] {
  const say = (t: string) => t.replace(/₹\s?([\d,]+)/g, (_, n: string) => `${n.replace(/,/g, "")} रुपये`);
  const out: string[] = [];
  for (const b of card.blocks) {
    out.push(say(b.text.hi));
    if (b.big) out.push(say(b.big.hi));
    for (const t of b.tails ?? []) out.push(say(t.hi));
  }
  return out;
}

/** Some voices stop partway through a long utterance, so long lines are cut at a sentence end. */
export function chunkForSpeech(text: string, max = 160): string[] {
  const sentences = text.split(/(?<=[।.!?])\s+/).filter(Boolean);
  const out: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if (cur && cur.length + 1 + s.length > max) {
      out.push(cur);
      cur = s;
    } else cur = cur ? `${cur} ${s}` : s;
  }
  if (cur) out.push(cur);
  return out;
}

// ---- the browser's voice -------------------------------------------------------------------------

/** The parts of the Web Speech API that are used, so a test can supply a fake. */
export interface SynthLike {
  getVoices(): { lang: string; name: string }[];
  speak(u: UtteranceLike): void;
  cancel(): void;
  addEventListener?(type: "voiceschanged", fn: () => void): void;
  removeEventListener?(type: "voiceschanged", fn: () => void): void;
}
export interface UtteranceLike {
  text: string;
  lang: string;
  rate: number;
  voice: { lang: string; name: string } | null;
  onend: ((e?: unknown) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
}
type UtteranceCtor = new (text: string) => UtteranceLike;

const isHindi = (v: { lang: string }) => /^hi([-_]|$)/i.test(v.lang);

export function createBrowserSpeech(
  synth: SynthLike | undefined = typeof window !== "undefined" ? (window.speechSynthesis as unknown as SynthLike | undefined) : undefined,
  Utterance: UtteranceCtor | undefined = typeof window !== "undefined" ? (window.SpeechSynthesisUtterance as unknown as UtteranceCtor | undefined) : undefined,
  waitMs = 1500,
): SpeechProvider {
  let stopped = false;

  const findVoice = async () => {
    if (!synth) return undefined;
    let voices = synth.getVoices();
    if (voices.length === 0 && synth.addEventListener) {
      // Browsers load their voices after the page, and say so with an event.
      await new Promise<void>((resolve) => {
        const done = () => {
          synth.removeEventListener?.("voiceschanged", done);
          resolve();
        };
        synth.addEventListener!("voiceschanged", done);
        setTimeout(done, waitMs);
      });
      voices = synth.getVoices();
    }
    return voices.find(isHindi);
  };

  return {
    id: "browser",
    async availability() {
      if (!synth || !Utterance) return { available: false, reason: "unsupported" };
      return (await findVoice()) ? { available: true } : { available: false, reason: "no_hindi_voice" };
    },
    async speak(lines) {
      if (!synth || !Utterance) throw new Error("speech is not supported here");
      // Reset before any waiting: a Stop pressed while the voice is still being found must not be lost.
      stopped = false;
      const voice = await findVoice();
      if (!voice) throw new Error("no Hindi voice is installed");
      const parts = lines.flatMap((l) => chunkForSpeech(l));
      for (const part of parts) {
        if (stopped) return;
        await new Promise<void>((resolve, reject) => {
          const u = new Utterance(part);
          u.lang = "hi-IN";
          u.voice = voice;
          u.rate = 0.9;
          u.onend = () => resolve();
          u.onerror = (e) => (stopped || e.error === "canceled" || e.error === "interrupted" ? resolve() : reject(new Error(e.error ?? "speech failed")));
          synth.speak(u);
        });
      }
    },
    stop() {
      stopped = true;
      synth?.cancel();
    },
  };
}

/** The provider the app uses. To use Polly later, change this one line. */
export const speech: SpeechProvider = createBrowserSpeech();
