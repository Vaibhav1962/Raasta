// The counter card's Hindi voice from Amazon Polly (voice Aditi, engine standard, hi-IN, us-east-1: all fixed
// on the server side, in audio/polly.ts). The page sends the card's Hindi lines to the audio endpoint and
// plays the MP3s it gets back, in order. It implements the same SpeechProvider as the browser's voice, so
// the card does not know which one is speaking. When Polly cannot be reached, createFallbackSpeech in
// speech.ts hands the lines it has not spoken yet to the browser's voice.

import type { SpeechAvailability, SpeechProvider } from "./speech";

/** A Polly failure, with how many lines had already been played, so the browser's voice can take over from the next one. */
export class PollyFailure extends Error {
  constructor(
    message: string,
    readonly spoken: number,
  ) {
    super(message);
    this.name = "PollyFailure";
  }
}

/** The parts of an <audio> element that are used, so a test can supply a fake. */
export interface AudioLike {
  src: string;
  onended: (() => void) | null;
  onerror: (() => void) | null;
  play(): Promise<void>;
  pause(): void;
}

export interface PollyDeps {
  fetchImpl?: typeof fetch;
  createAudio?: () => AudioLike;
  /** How long to wait for the audio before giving up, in ms. */
  timeoutMs?: number;
}

/** A silent, 44-byte WAV. Playing it inside the tap unlocks the audio element, so the real audio can start after the network wait. */
export const SILENCE = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

export const POLLY_WAIT_MS = 12_000;

export function createPollySpeech(url: string, deps: PollyDeps = {}): SpeechProvider {
  const fetchImpl = deps.fetchImpl ?? (typeof fetch !== "undefined" ? fetch.bind(globalThis) : undefined);
  const createAudio = deps.createAudio ?? (typeof Audio !== "undefined" ? () => new Audio() as unknown as AudioLike : undefined);
  const timeoutMs = deps.timeoutMs ?? POLLY_WAIT_MS;

  let stopped = false;
  let controller: AbortController | null = null;
  let audio: AudioLike | null = null;
  let endCurrent: (() => void) | null = null;

  const playOne = (el: AudioLike, mp3: string) =>
    new Promise<void>((resolve, reject) => {
      endCurrent = resolve;
      el.onended = () => resolve();
      el.onerror = () => reject(new Error("the audio could not be played"));
      el.src = `data:audio/mpeg;base64,${mp3}`;
      el.play().catch(reject);
    });

  return {
    id: "polly",
    async availability(): Promise<SpeechAvailability> {
      // Whether Polly will answer is only known by asking, so this says yes whenever the page can try.
      return fetchImpl && createAudio ? { available: true } : { available: false, reason: "unsupported" };
    },
    async speak(lines) {
      if (!fetchImpl || !createAudio) throw new PollyFailure("this page cannot play audio", 0);
      stopped = false;
      const el = createAudio();
      audio = el;
      // Inside the tap: start the silent clip so the browser lets this element play later.
      el.src = SILENCE;
      el.play().catch(() => undefined);

      controller = new AbortController();
      const timer = setTimeout(() => controller?.abort(), timeoutMs);
      let clips: string[];
      try {
        const res = await fetchImpl(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lines }), signal: controller.signal });
        if (!res.ok) throw new Error(`the audio service answered ${res.status}`);
        const data = (await res.json()) as { audio?: { mp3?: unknown }[] };
        if (!Array.isArray(data.audio) || data.audio.length !== lines.length || !data.audio.every((a) => typeof a?.mp3 === "string" && a.mp3.length > 0)) {
          throw new Error("the audio service sent something unexpected");
        }
        clips = data.audio.map((a) => a.mp3 as string);
      } catch (e) {
        if (stopped) return;
        throw new PollyFailure(e instanceof Error ? e.message : "the audio could not be fetched", 0);
      } finally {
        clearTimeout(timer);
      }

      for (let i = 0; i < clips.length; i += 1) {
        if (stopped) return;
        try {
          await playOne(el, clips[i]!);
        } catch (e) {
          if (stopped) return;
          throw new PollyFailure(e instanceof Error ? e.message : "playback failed", i);
        }
      }
    },
    stop() {
      stopped = true;
      controller?.abort();
      audio?.pause();
      endCurrent?.();
    },
  };
}
