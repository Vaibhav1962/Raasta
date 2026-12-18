// POST /audio: the counter card's Hindi lines, spoken by Amazon Polly (voice Aditi, engine standard, hi-IN,
// us-east-1: see audio/polly.ts). The function's role may call polly:SynthesizeSpeech and nothing else.
// A request is refused unless it is a few short lines of Hindi, so this is not a general text-to-speech
// service. Nothing is stored and nothing is logged: no body, no text, no error message.

import { audioResponse, createCache, createPollySynth, type Cache, type Synth } from "../audio/polly";
import { bodyOf, json, methodOf, type FunctionUrlEvent, type FunctionUrlResult } from "./http";

/** The handler, with its voice and cache supplied, so a test can use fakes. */
export function audioHandler(synth: Synth, cache: Cache) {
  return async (event: FunctionUrlEvent): Promise<FunctionUrlResult> => {
    if (methodOf(event) !== "POST") return json(405, { error: "POST only" });
    const out = await audioResponse(bodyOf(event), synth, cache);
    return { statusCode: out.statusCode, headers: { "content-type": "application/json", "cache-control": "no-store" }, body: out.body };
  };
}

// One cache per warm container: a line already made is not made, or paid for, again.
export const handler = audioHandler(createPollySynth(), createCache());
