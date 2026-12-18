// The Hindi voice for the counter card, on Amazon Polly. One voice, one engine, one language code, one
// Region, all fixed here so nothing else in the app can pick another by accident:
//   voice Aditi, engine standard, language code hi-IN, Region us-east-1.
// The neural voice that was tried first hung on this account, so this file does not use a neural engine.
//
// This module has no browser code and no AWS call outside createPollySynth(), so the same functions run
// behind the dev server today and behind a Lambda later. Nothing here reads the passenger's name, email
// or claim: it is given Hindi lines and returns audio.

import { createHash } from "node:crypto";

export const POLLY_REGION = "us-east-1";
export const POLLY_VOICE = { VoiceId: "Aditi", Engine: "standard", LanguageCode: "hi-IN", OutputFormat: "mp3" } as const;

/**
 * The most a request may hold, set from the real cards: across about 9,500 fact combinations (all three
 * events, both airlines, every cause the rules file names) the longest spoken line is 74 characters, the
 * most lines is 9 and the most characters on one card is 471. These are those figures plus a small margin,
 * so a caller cannot use this as a general text-to-speech service. tests/audio-lambda.test.ts re-measures
 * the cards and fails if the cap and the real text drift apart.
 */
export const LIMITS = { lines: 12, lineChars: 100, totalChars: 600, bodyBytes: 4096 } as const;

/** Hindi (Devanagari) letters, digits, spaces and the punctuation a card line uses. No markup, no other script. */
const ALLOWED = /^[\p{Script=Devanagari}\p{N}A-Za-z\s.,:;!?()'’"“”%/\-–।₹]+$/u;
const HINDI = /\p{Script=Devanagari}/u;
/** A Polly call that takes longer than this is abandoned, so the browser's voice can take over. */
export const POLLY_TIMEOUT_MS = 10_000;

/** Turns one Hindi line into MP3 bytes. */
export type Synth = (text: string, signal?: AbortSignal) => Promise<Uint8Array>;

export interface AudioLine {
  text: string;
  /** The MP3, base64. */
  mp3: string;
}

export type Parsed = { lines: string[] } | { error: string };

/** Checks a request body of the form {"lines": ["…", …]}. */
export function parseRequest(body: unknown): Parsed {
  const lines = (body as { lines?: unknown } | null)?.lines;
  if (!Array.isArray(lines) || lines.length === 0) return { error: "lines must be a list with at least one line" };
  if (lines.length > LIMITS.lines) return { error: `at most ${LIMITS.lines} lines` };
  let total = 0;
  for (const l of lines) {
    if (typeof l !== "string" || l.trim() === "") return { error: "every line must be some text" };
    if (l.length > LIMITS.lineChars) return { error: `a line can be at most ${LIMITS.lineChars} characters` };
    if (!HINDI.test(l) || !ALLOWED.test(l)) return { error: "every line must be Hindi text, with no markup" };
    total += l.length;
  }
  if (total > LIMITS.totalChars) return { error: `at most ${LIMITS.totalChars} characters in all` };
  return { lines: lines as string[] };
}

// ---- cache ---------------------------------------------------------------------------------------

/** Audio already made for a line, by a hash of the voice and the text. In memory only: an S3 cache is not written yet. */
export function createCache(max = 200) {
  const m = new Map<string, Uint8Array>();
  return {
    key: (text: string) => createHash("sha256").update(JSON.stringify([POLLY_VOICE, text])).digest("hex"),
    get: (k: string) => m.get(k),
    set(k: string, v: Uint8Array) {
      if (m.size >= max) m.delete(m.keys().next().value!);
      m.set(k, v);
    },
    get size() {
      return m.size;
    },
  };
}
export type Cache = ReturnType<typeof createCache>;

// ---- Polly ---------------------------------------------------------------------------------------

/** The parts of the AWS SDK that are used, so a test can supply a fake. */
export interface SdkLike {
  PollyClient: new (config: { region: string }) => { send(cmd: unknown, opts?: { abortSignal?: AbortSignal }): Promise<{ AudioStream?: { transformToByteArray(): Promise<Uint8Array> } }> };
  SynthesizeSpeechCommand: new (input: { Text: string; VoiceId: string; Engine: string; LanguageCode: string; OutputFormat: string }) => unknown;
}

/** The real thing: loads the SDK on first use, so a server that never asks for audio never loads it. */
export function createPollySynth(load: () => Promise<SdkLike> = () => import("@aws-sdk/client-polly") as unknown as Promise<SdkLike>): Synth {
  let client: Promise<InstanceType<SdkLike["PollyClient"]>> | undefined;
  return async (text, signal) => {
    const sdk = await load();
    client ??= Promise.resolve(new sdk.PollyClient({ region: POLLY_REGION }));
    const out = await (await client).send(new sdk.SynthesizeSpeechCommand({ Text: text, ...POLLY_VOICE }), { abortSignal: signal ?? AbortSignal.timeout(POLLY_TIMEOUT_MS) });
    if (!out.AudioStream) throw new Error("Polly returned no audio");
    return out.AudioStream.transformToByteArray();
  };
}

/** Audio for every line, in order. A line already made is not made again. Any failure fails the whole request. */
export async function synthesizeLines(lines: string[], synth: Synth, cache: Cache = createCache(), concurrency = 4): Promise<AudioLine[]> {
  const out: AudioLine[] = new Array(lines.length);
  let next = 0;
  const worker = async () => {
    for (let i = next++; i < lines.length; i = next++) {
      const text = lines[i]!;
      const k = cache.key(text);
      let bytes = cache.get(k);
      if (!bytes) {
        bytes = await synth(text, AbortSignal.timeout(POLLY_TIMEOUT_MS));
        cache.set(k, bytes);
      }
      out[i] = { text, mp3: Buffer.from(bytes).toString("base64") };
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, lines.length) }, worker));
  return out;
}

export interface AudioResponse {
  statusCode: number;
  body: string;
}

/** The whole request in one function: a JSON body in, a status and a JSON body out. A Lambda handler can wrap this as it is. */
export async function audioResponse(rawBody: string, synth: Synth, cache?: Cache): Promise<AudioResponse> {
  const json = (statusCode: number, o: unknown): AudioResponse => ({ statusCode, body: JSON.stringify(o) });
  if (Buffer.byteLength(rawBody, "utf8") > LIMITS.bodyBytes) return json(413, { error: "request too large" });
  let parsed: Parsed;
  try {
    parsed = parseRequest(JSON.parse(rawBody));
  } catch {
    return json(400, { error: "the body must be JSON" });
  }
  if ("error" in parsed) return json(400, { error: parsed.error });
  try {
    const audio = await synthesizeLines(parsed.lines, synth, cache);
    return json(200, { voice: { id: POLLY_VOICE.VoiceId, engine: POLLY_VOICE.Engine, languageCode: POLLY_VOICE.LanguageCode, region: POLLY_REGION }, audio });
  } catch {
    // The reason stays on the server: it can name an account or a Region.
    return json(502, { error: "the voice service did not return audio" });
  }
}
