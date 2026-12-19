// POST /api/audio on the dev server: the counter card's Hindi lines go to Polly (voice Aditi, engine
// standard, hi-IN, us-east-1, see ../audio/polly.ts) and the audio comes back. It uses whatever AWS
// credentials the machine running the dev server has. Where there are none, or Polly does not answer, it
// answers 502 and the page falls back to the browser's own voice. In production the same path would be a
// Lambda behind the same URL, wrapping the same audioResponse().

import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { audioResponse, createCache, createPollySynth, LIMITS, type Cache, type Synth } from "../audio/polly";

type Next = () => void;
type Req = IncomingMessage;
type Res = ServerResponse;

export const AUDIO_PATH = "/api/audio";

export async function handleAudio(req: Req, res: Res, next: Next, synth: Synth, cache: Cache): Promise<void> {
  if ((req.url ?? "").split("?")[0] !== AUDIO_PATH) return next();
  const send = (statusCode: number, body: string) => {
    res.statusCode = statusCode;
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.end(body);
  };
  if (req.method !== "POST") return send(405, JSON.stringify({ error: "POST only" }));

  let raw = "";
  let tooBig = false;
  await new Promise<void>((resolve) => {
    req.on("data", (chunk: Buffer | string) => {
      if (tooBig) return;
      raw += chunk.toString();
      if (raw.length > LIMITS.bodyBytes) tooBig = true;
    });
    req.on("end", () => resolve());
    req.on("error", () => resolve());
  });
  if (tooBig) return send(413, JSON.stringify({ error: "request too large" }));
  const out = await audioResponse(raw, synth, cache);
  send(out.statusCode, out.body);
}

export function pollyDev(): Plugin {
  const synth = createPollySynth();
  const cache = createCache();
  // The hook must return nothing: a returned value is run by Vite as a post-hook.
  const use = (server: { middlewares: { use(fn: (req: Req, res: Res, next: Next) => void): unknown } }): void => {
    server.middlewares.use((req: Req, res: Res, next: Next) => void handleAudio(req, res, next, synth, cache));
  };
  return { name: "praapya-polly-dev", configureServer: use, configurePreviewServer: use };
}
