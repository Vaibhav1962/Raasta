// The Hindi voice on Amazon Polly: voice Aditi, engine standard, language code hi-IN, Region us-east-1, with
// the browser's voice as the fallback. Nothing here calls AWS: the SDK, the network and the audio element
// are all fakes. (A single real call was made by hand once, outside the tests.)

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { audioResponse, createCache, createPollySynth, LIMITS, parseRequest, POLLY_REGION, POLLY_VOICE, synthesizeLines, type SdkLike, type Synth } from "../audio/polly";
import { createPollySpeech, PollyFailure, SILENCE, type AudioLike } from "../web/src/lib/pollySpeech";
import { createFallbackSpeech, type SpeechProvider } from "../web/src/lib/speech";
import { AUDIO_PATH, handleAudio } from "../web/polly-dev";

const LINES = ["मेरी उड़ान रद्द की गई।", "10000 रुपये तक", "जब तक कारण असाधारण परिस्थितियों में से एक न हो।"];
const bytesOf = (s: string) => new TextEncoder().encode(s);

describe("the voice is fixed", () => {
  it("is Aditi, standard, hi-IN, mp3, in us-east-1", () => {
    expect(POLLY_VOICE).toEqual({ VoiceId: "Aditi", Engine: "standard", LanguageCode: "hi-IN", OutputFormat: "mp3" });
    expect(POLLY_REGION).toBe("us-east-1");
  });

  it("no source file names the neural voice or the neural engine", () => {
    for (const f of ["audio/polly.ts", "web/polly-dev.ts", "web/src/lib/pollySpeech.ts", "web/src/lib/speech.ts"]) {
      const src = readFileSync(f, "utf8").replace(/^\s*\/\/.*$/gm, ""); // the comments may explain why
      expect(src, f).not.toMatch(/kajal/i);
      expect(src, f).not.toMatch(/neural/i);
    }
  });
});

describe("createPollySynth: what is sent to Polly", () => {
  const fakeSdk = () => {
    const seen: { region?: string; input?: Record<string, unknown>; opts?: { abortSignal?: AbortSignal } }[] = [];
    const sdk = {
      PollyClient: class {
        constructor(readonly config: { region: string }) {
          seen.push({ region: config.region });
        }
        async send(cmd: unknown, opts?: { abortSignal?: AbortSignal }) {
          seen.push({ input: (cmd as { input: Record<string, unknown> }).input, opts });
          return { AudioStream: { transformToByteArray: async () => bytesOf("mp3") } };
        }
      },
      SynthesizeSpeechCommand: class {
        constructor(readonly input: Record<string, unknown>) {}
      },
    } as unknown as SdkLike;
    return { sdk, seen };
  };

  it("one call: the text, voice Aditi, engine standard, hi-IN, mp3, from us-east-1, with a time limit", async () => {
    const { sdk, seen } = fakeSdk();
    const synth = createPollySynth(async () => sdk);
    const out = await synth("नमस्ते");
    expect(Buffer.from(out).toString()).toBe("mp3");
    expect(seen[0]!.region).toBe("us-east-1");
    expect(seen[1]!.input).toEqual({ Text: "नमस्ते", VoiceId: "Aditi", Engine: "standard", LanguageCode: "hi-IN", OutputFormat: "mp3" });
    expect(seen[1]!.opts?.abortSignal).toBeInstanceOf(AbortSignal);
  });

  it("one client for many calls", async () => {
    const { sdk, seen } = fakeSdk();
    const synth = createPollySynth(async () => sdk);
    await synth("एक");
    await synth("दो");
    expect(seen.filter((s) => s.region).length).toBe(1);
  });

  it("a reply with no audio is an error", async () => {
    const sdk = {
      PollyClient: class {
        async send() {
          return {};
        }
      },
      SynthesizeSpeechCommand: class {},
    } as unknown as SdkLike;
    await expect(createPollySynth(async () => sdk)("x")).rejects.toThrow(/no audio/);
  });
});

describe("the request", () => {
  it("accepts a list of lines", () => {
    expect(parseRequest({ lines: LINES })).toEqual({ lines: LINES });
  });

  it("rejects everything else", () => {
    for (const bad of [null, {}, { lines: [] }, { lines: "x" }, { lines: [1] }, { lines: ["  "] }, { lines: ["a".repeat(LIMITS.lineChars + 1)] }, { lines: Array(LIMITS.lines + 1).fill("a") }, { lines: Array(8).fill("a".repeat(LIMITS.lineChars)) }]) {
      expect(parseRequest(bad), JSON.stringify(bad).slice(0, 40)).toHaveProperty("error");
    }
  });
});

describe("synthesizeLines and audioResponse", () => {
  const counting = () => {
    const calls: string[] = [];
    const synth: Synth = async (t) => {
      calls.push(t);
      return bytesOf(`mp3:${t}`);
    };
    return { calls, synth };
  };

  it("returns the audio of every line, in order, as base64", async () => {
    const { synth } = counting();
    const out = await synthesizeLines(LINES, synth);
    expect(out.map((o) => o.text)).toEqual(LINES);
    expect(out.map((o) => Buffer.from(o.mp3, "base64").toString())).toEqual(LINES.map((l) => `mp3:${l}`));
  });

  it("makes a line once: the second time it comes from the cache", async () => {
    const { calls, synth } = counting();
    const cache = createCache();
    await synthesizeLines(LINES, synth, cache);
    await synthesizeLines(LINES, synth, cache);
    expect(calls.length).toBe(LINES.length);
    expect(cache.size).toBe(LINES.length);
  });

  it("the cache is bounded", () => {
    const cache = createCache(2);
    for (const t of ["a", "b", "c"]) cache.set(cache.key(t), bytesOf(t));
    expect(cache.size).toBe(2);
    expect(cache.get(cache.key("a"))).toBeUndefined();
  });

  it("200 with the voice named, 400 for a bad request, 502 when Polly fails, and never the reason", async () => {
    const { synth } = counting();
    const ok = await audioResponse(JSON.stringify({ lines: LINES }), synth);
    expect(ok.statusCode).toBe(200);
    expect(JSON.parse(ok.body).voice).toEqual({ id: "Aditi", engine: "standard", languageCode: "hi-IN", region: "us-east-1" });
    expect((await audioResponse("not json", synth)).statusCode).toBe(400);
    expect((await audioResponse(JSON.stringify({ lines: [] }), synth)).statusCode).toBe(400);
    expect((await audioResponse("x".repeat(LIMITS.bodyBytes + 1), synth)).statusCode).toBe(413);
    const failing: Synth = async () => {
      throw new Error("AccessDenied for arn:aws:iam::000000000000:root");
    };
    const bad = await audioResponse(JSON.stringify({ lines: LINES }), failing);
    expect(bad.statusCode).toBe(502);
    expect(bad.body).not.toMatch(/arn:|AccessDenied|000000/);
  });
});

describe("the dev endpoint", () => {
  const run = async (url: string, method: string, body: string, synth: Synth = async (t) => bytesOf(t)) => {
    const res = { statusCode: 0, headers: {} as Record<string, string>, body: "", setHeader(k: string, v: string) { this.headers[k] = v; }, end(b?: string) { this.body = b ?? ""; } };
    const handlers: Record<string, (c?: unknown) => void> = {};
    const req = { url, method, on: (ev: string, fn: (c?: unknown) => void) => void (handlers[ev] = fn) };
    let nexted = false;
    const done = handleAudio(req as never, res as never, () => void (nexted = true), synth, createCache());
    handlers.data?.(body);
    handlers.end?.();
    await done;
    return { res, nexted };
  };

  it("answers POST /api/audio with the audio and leaves every other path alone", async () => {
    expect(AUDIO_PATH).toBe("/api/audio");
    const ok = await run("/api/audio", "POST", JSON.stringify({ lines: LINES }));
    expect(ok.res.statusCode).toBe(200);
    expect(ok.res.headers["Cache-Control"]).toBe("no-store");
    expect(JSON.parse(ok.res.body).audio).toHaveLength(LINES.length);
    expect((await run("/api/metar?ids=VIDP", "GET", "")).nexted).toBe(true);
    expect((await run("/", "GET", "")).nexted).toBe(true);
  });

  it("refuses GET, an oversize body and a bad body", async () => {
    expect((await run("/api/audio", "GET", "")).res.statusCode).toBe(405);
    expect((await run("/api/audio", "POST", "x".repeat(LIMITS.bodyBytes + 10))).res.statusCode).toBe(413);
    expect((await run("/api/audio", "POST", "{}")).res.statusCode).toBe(400);
  });
});

// ---- the page ------------------------------------------------------------------------------------

function fakeAudio() {
  const played: string[] = [];
  const a: AudioLike & { paused: boolean; endAfter: boolean; failOn: number } = {
    src: "",
    onended: null,
    onerror: null,
    paused: false,
    endAfter: true,
    failOn: -1,
    async play() {
      if (this.src === SILENCE) return;
      played.push(this.src);
      if (played.length - 1 === this.failOn) queueMicrotask(() => this.onerror?.());
      else if (this.endAfter) queueMicrotask(() => this.onended?.());
    },
    pause() {
      this.paused = true;
    },
  };
  return { a, played };
}
const reply = (lines: string[], status = 200) => async () =>
  new Response(JSON.stringify({ audio: lines.map((l) => ({ text: l, mp3: Buffer.from(`mp3:${l}`).toString("base64") })) }), { status });
const unwrap = (src: string) => Buffer.from(src.replace("data:audio/mpeg;base64,", ""), "base64").toString();

describe("PollySpeech in the page", () => {
  it("sends the lines, nothing else, and plays each clip in order", async () => {
    const { a, played } = fakeAudio();
    let sent: { url?: string; init?: RequestInit } = {};
    const p = createPollySpeech("/api/audio", {
      fetchImpl: (async (url: string, init: RequestInit) => {
        sent = { url, init };
        return reply(LINES)();
      }) as never,
      createAudio: () => a,
    });
    await p.speak(LINES);
    expect(sent.url).toBe("/api/audio");
    expect(sent.init?.method).toBe("POST");
    expect(JSON.parse(sent.init?.body as string)).toEqual({ lines: LINES });
    expect(played.map(unwrap)).toEqual(LINES.map((l) => `mp3:${l}`));
    expect(played.every((s) => s.startsWith("data:audio/mpeg;base64,"))).toBe(true);
  });

  it("is a SpeechProvider with id polly", async () => {
    const { a } = fakeAudio();
    const p = createPollySpeech("/x", { fetchImpl: reply([]) as never, createAudio: () => a });
    expect(p.id).toBe("polly");
    expect(await p.availability()).toEqual({ available: true });
    expect(await createPollySpeech("/x", { fetchImpl: undefined, createAudio: undefined }).availability()).toBeDefined();
  });

  it("fails with 0 lines spoken when the service answers an error, sends nonsense, or the wrong number of clips", async () => {
    for (const fetchImpl of [reply(LINES, 502), async () => new Response("<html>", { status: 200 }), reply(LINES.slice(1))]) {
      const { a, played } = fakeAudio();
      const p = createPollySpeech("/x", { fetchImpl: fetchImpl as never, createAudio: () => a });
      const err = await p.speak(LINES).catch((e) => e);
      expect(err).toBeInstanceOf(PollyFailure);
      expect(err.spoken).toBe(0);
      expect(played).toEqual([]);
    }
  });

  it("gives up after the time limit", async () => {
    const { a } = fakeAudio();
    const hang = ((_u: string, init: RequestInit) => new Promise((_, rej) => init.signal?.addEventListener("abort", () => rej(new Error("aborted"))))) as never;
    const p = createPollySpeech("/x", { fetchImpl: hang, createAudio: () => a, timeoutMs: 20 });
    const err = await p.speak(LINES).catch((e) => e);
    expect(err).toBeInstanceOf(PollyFailure);
    expect(err.spoken).toBe(0);
  });

  it("a playback error part-way says how many lines were spoken", async () => {
    const { a } = fakeAudio();
    a.failOn = 1;
    const p = createPollySpeech("/x", { fetchImpl: reply(LINES) as never, createAudio: () => a });
    const err = await p.speak(LINES).catch((e) => e);
    expect(err).toBeInstanceOf(PollyFailure);
    expect(err.spoken).toBe(1);
  });

  it("Stop ends the clip and is not an error", async () => {
    const { a, played } = fakeAudio();
    a.endAfter = false;
    const p = createPollySpeech("/x", { fetchImpl: reply(LINES) as never, createAudio: () => a });
    const done = p.speak(LINES);
    await new Promise((r) => setTimeout(r, 10));
    p.stop();
    await expect(done).resolves.toBeUndefined();
    expect(a.paused).toBe(true);
    expect(played.length).toBe(1);
  });

  it("Stop while the audio is still being fetched is not an error either", async () => {
    const { a, played } = fakeAudio();
    const slow = ((_u: string, init: RequestInit) => new Promise((_, rej) => init.signal?.addEventListener("abort", () => rej(new Error("aborted"))))) as never;
    const p = createPollySpeech("/x", { fetchImpl: slow, createAudio: () => a });
    const done = p.speak(LINES);
    p.stop();
    await expect(done).resolves.toBeUndefined();
    expect(played).toEqual([]);
  });

  it("starts a silent clip inside the tap, before the network wait", async () => {
    const { a } = fakeAudio();
    const srcs: string[] = [];
    const watch = new Proxy(a, { set: (t, k, v) => ((k === "src" && srcs.push(v as string), Reflect.set(t, k, v))) });
    const p = createPollySpeech("/x", { fetchImpl: reply(LINES) as never, createAudio: () => watch });
    await p.speak(LINES);
    expect(srcs[0]).toBe(SILENCE);
  });
});

describe("Polly first, the browser's voice as the fallback", () => {
  const stub = (id: string, over: Partial<SpeechProvider> = {}) => {
    const spoke: string[][] = [];
    const p: SpeechProvider & { spoke: string[][]; stops: number } = {
      id,
      spoke,
      stops: 0,
      availability: async () => ({ available: true }),
      speak: async (l) => void spoke.push(l),
      stop() {
        this.stops += 1;
      },
      ...over,
    };
    return p;
  };

  it("Polly speaks and the browser stays quiet", async () => {
    const polly = stub("polly");
    const browser = stub("browser");
    await createFallbackSpeech(polly, browser).speak(LINES);
    expect(polly.spoke).toEqual([LINES]);
    expect(browser.spoke).toEqual([]);
  });

  it("when Polly fails before any audio, the browser says every line", async () => {
    const polly = stub("polly", { speak: async () => { throw new PollyFailure("down", 0); } });
    const browser = stub("browser");
    await createFallbackSpeech(polly, browser).speak(LINES);
    expect(browser.spoke).toEqual([LINES]);
  });

  it("when Polly fails after two lines, the browser takes over from the third, so nothing is said twice", async () => {
    const polly = stub("polly", { speak: async () => { throw new PollyFailure("cut", 2); } });
    const browser = stub("browser");
    await createFallbackSpeech(polly, browser).speak(LINES.concat("चौथी पंक्ति"));
    expect(browser.spoke).toEqual([[LINES[2]!, "चौथी पंक्ति"]]);
  });

  it("an error with no count counts as nothing spoken", async () => {
    const polly = stub("polly", { speak: async () => { throw new Error("boom"); } });
    const browser = stub("browser");
    await createFallbackSpeech(polly, browser).speak(LINES);
    expect(browser.spoke).toEqual([LINES]);
  });

  it("when both fail, the error reaches the card", async () => {
    const polly = stub("polly", { speak: async () => { throw new PollyFailure("down", 0); } });
    const browser = stub("browser", { speak: async () => { throw new Error("no Hindi voice is installed"); } });
    await expect(createFallbackSpeech(polly, browser).speak(LINES)).rejects.toThrow(/no Hindi voice/);
  });

  it("Stop stops both and a stopped Polly does not start the browser", async () => {
    let release!: () => void;
    const polly = stub("polly", { speak: () => new Promise<void>((_, rej) => (release = () => rej(new PollyFailure("aborted", 0)))) });
    const browser = stub("browser");
    const both = createFallbackSpeech(polly, browser);
    const done = both.speak(LINES);
    both.stop();
    release();
    await expect(done).resolves.toBeUndefined();
    expect(browser.spoke).toEqual([]);
    expect(polly.stops).toBe(1);
    expect(browser.stops).toBe(1);
  });

  it("available when either voice is, and says why when neither is", async () => {
    const no = { available: false, reason: "no_hindi_voice" } as const;
    expect(await createFallbackSpeech(stub("p"), stub("b", { availability: async () => no })).availability()).toEqual({ available: true });
    expect(await createFallbackSpeech(stub("p", { availability: async () => ({ available: false, reason: "unsupported" }) }), stub("b")).availability()).toEqual({ available: true });
    expect(await createFallbackSpeech(stub("p", { availability: async () => ({ available: false, reason: "unsupported" }) }), stub("b", { availability: async () => no })).availability()).toEqual(no);
  });

  it("the id names both", () => {
    expect(createFallbackSpeech(stub("polly"), stub("browser")).id).toBe("polly+browser");
  });
});
