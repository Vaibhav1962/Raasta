// POST /audio: Aditi on Polly behind a function URL, for the card's Hindi lines and nothing else.
// The handler is tested with a fake voice; no AWS call is made here.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { audioHandler } from "../backend/audio";
import type { FunctionUrlEvent } from "../backend/http";
import { createCache, LIMITS, parseRequest, POLLY_VOICE, type Synth } from "../audio/polly";
import { decide, defaultRules, type Facts } from "../rules";
import { buildCard } from "../web/src/lib/card";
import { passengerState, replayDays } from "../web/src/lib/replay";
import { runSample, sampleList } from "../web/src/lib/samples";
import { speechLines } from "../web/src/lib/speech";

const today = { y: 2026, m: 12, d: 17 };
const post = (body: string, over: Partial<FunctionUrlEvent> = {}): FunctionUrlEvent => ({ requestContext: { http: { method: "POST" } }, body, isBase64Encoded: false, ...over });
const fake = () => {
  const calls: string[] = [];
  const synth: Synth = async (t) => {
    calls.push(t);
    return new TextEncoder().encode(`mp3:${t}`);
  };
  return { calls, synth, handler: audioHandler(synth, createCache()) };
};
/** Every spoken line of the card for thousands of combinations of facts, to find the longest real text. */
function measureCards() {
  const at = (h: number, m = 0) => `2026-12-20T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+05:30`;
  const reasons = [null, "weather", "fog", "dense fog at Delhi", "operational reasons", "crew unavailability", "technical issue", "air traffic control", "security risk", "natural disaster", "aircraft arrived late"];
  const facts: Facts[] = [];
  for (const [airline, fn] of [["IndiGo", "6E 2134"], ["Air India", "AI 101"], ["Other", "XX 9999"]] as const) {
    for (const reason of reasons)
      for (const told of ["2026-12-19T20:00:00+05:30", "2026-12-20T05:00:00+05:30", "2026-12-20T07:30:00+05:30", "2026-12-10T09:00:00+05:30"])
        for (const arr of [7, 8, 9, 12])
          for (const contact of [true, false])
            for (const fare of [null, 9000, 25000])
              facts.push({ event: "cancellation", airline, flightNumber: fn, scheduledDeparture: at(6), scheduledArrival: at(arr, 30), toldAt: told, reason, contactGiven: contact, baseFarePlusFuelInr: fare });
    for (const reason of reasons)
      for (const d of [7, 8, 9, 10, 12, 14, 20])
        for (const arr of [9, 12, 15])
          for (const ci of [true, false, undefined])
            for (const dom of [true, false, undefined]) facts.push({ event: "delay", airline, flightNumber: fn, scheduledDeparture: at(6), scheduledArrival: at(arr, 30), delayedDeparture: at(d), reason, checkedInOnTime: ci, domestic: dom });
    for (const alt of [null, at(6, 30), at(8), at(12), at(20)])
      for (const ob of [true, false, undefined])
        for (const fare of [null, 9000, 30000])
          facts.push({ event: "denied_boarding", airline, flightNumber: fn, scheduledDeparture: at(6), scheduledArrival: at(8, 30), alternateDeparture: alt, deniedDueToOverbooking: ob, baseFarePlusFuelInr: fare });
  }
  let valid = 0, maxLine = 0, maxLines = 0, maxTotal = 0;
  for (const f of facts) {
    const d = decide(f, defaultRules);
    if (d.status !== "ok") continue;
    valid += 1;
    const lines = speechLines(buildCard(d, f.flightNumber, defaultRules));
    maxLine = Math.max(maxLine, ...lines.map((l) => l.length));
    maxLines = Math.max(maxLines, lines.length);
    maxTotal = Math.max(maxTotal, lines.reduce((a, l) => a + l.length, 0));
  }
  return { valid, maxLine, maxLines, maxTotal };
}

const LINES = ["मेरी उड़ान 6E 2134 24 घंटे से कम सूचना पर रद्द की गई।", "10000 रुपये तक"];

describe("the card's own lines are accepted", () => {
  // Every card the app can show for a sample or a replay: its spoken lines must pass the Lambda's checks.
  const cards: { name: string; lines: string[] }[] = [
    ...sampleList().map((s) => {
      const r = runSample(s, today);
      return { name: `sample ${s.id}`, d: r.decision, f: r.form.flightNumber };
    }),
    ...replayDays().flatMap((day) =>
      day.passengers.map((p) => {
        const st = passengerState(day, p);
        return { name: `replay ${day.id}/${p.id}`, d: st.decision, f: st.form.flightNumber };
      }),
    ),
  ]
    .filter((c) => c.d.status === "ok")
    .map((c) => ({ name: c.name, lines: speechLines(buildCard(c.d as never, c.f.trim() || "6E 1", defaultRules)) }));

  it("there are cards to check", () => expect(cards.length).toBeGreaterThanOrEqual(3));

  for (const c of cards) {
    it(`${c.name}: ${c.lines.length} lines pass the limits and the Hindi check`, () => {
      expect(parseRequest({ lines: c.lines })).toEqual({ lines: c.lines });
    });
  }

  it("the limits are the real cards plus a small margin (measured over every event, airline and cause)", () => {
    const m = measureCards();
    expect(m.valid).toBeGreaterThan(5000);
    expect(m.maxLine, "a real line is longer than the cap").toBeLessThanOrEqual(LIMITS.lineChars);
    expect(LIMITS.lineChars, "the cap is far above the longest real line").toBeLessThanOrEqual(m.maxLine + 30);
    expect(m.maxLines).toBeLessThanOrEqual(LIMITS.lines);
    expect(LIMITS.lines).toBeLessThanOrEqual(m.maxLines + 4);
    expect(m.maxTotal).toBeLessThanOrEqual(LIMITS.totalChars);
    expect(LIMITS.totalChars).toBeLessThanOrEqual(m.maxTotal + 150);
  });
});

describe("anything that is not a few short lines of Hindi is refused", () => {
  const refuse = (lines: unknown) => expect(parseRequest({ lines }), JSON.stringify(lines).slice(0, 50)).toHaveProperty("error");

  it("English or other scripts", () => {
    refuse(["Please read this out loud"]);
    refuse(["Bonjour tout le monde"]);
    refuse(["你好"]);
    refuse(["12345"]);
  });

  it("markup and control characters", () => {
    refuse(["<speak>मेरी उड़ान</speak>"]);
    refuse(["मेरी उड़ान <break time='5s'/>"]);
    refuse(["मेरी उड़ान\u0000"]);
    refuse(["मेरी उड़ान & रद्द"]);
    refuse(["मेरी उड़ान {x}"]);
  });

  it("too many lines, too long a line, too much in all", () => {
    refuse(Array(LIMITS.lines + 1).fill("मेरी उड़ान"));
    refuse(["क".repeat(LIMITS.lineChars + 1)]);
    refuse(Array(LIMITS.lines).fill("क".repeat(LIMITS.lineChars)));
  });

  it("not a list of strings", () => {
    refuse([]);
    refuse("मेरी उड़ान");
    refuse([1, 2]);
    refuse([null]);
    refuse([["मेरी उड़ान"]]);
  });
});

describe("the handler", () => {
  it("answers 200 with the voice named and one clip per line, calling Polly for each line only", async () => {
    const { handler, calls } = fake();
    const res = await handler(post(JSON.stringify({ lines: LINES })));
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("application/json");
    const body = JSON.parse(res.body);
    expect(body.voice).toEqual({ id: "Aditi", engine: "standard", languageCode: "hi-IN", region: "us-east-1" });
    expect(body.audio.map((a: { text: string }) => a.text)).toEqual(LINES);
    expect(calls.sort()).toEqual([...LINES].sort());
  });

  it("makes a repeated line once", async () => {
    const { handler, calls } = fake();
    await handler(post(JSON.stringify({ lines: LINES })));
    await handler(post(JSON.stringify({ lines: LINES })));
    expect(calls.length).toBe(LINES.length);
  });

  it("only POST; the voice is never called for anything refused", async () => {
    const { handler, calls } = fake();
    for (const method of ["GET", "PUT", "DELETE", ""]) expect((await handler({ requestContext: { http: { method } }, body: JSON.stringify({ lines: LINES }) })).statusCode).toBe(405);
    for (const bad of ["", "nope", "{}", JSON.stringify({ lines: ["hello"] }), JSON.stringify({ lines: [] }), "x".repeat(LIMITS.bodyBytes + 1), JSON.stringify({ lines: ["क".repeat(LIMITS.bodyBytes)] })]) {
      const res = await handler(post(bad));
      expect([400, 413], bad.slice(0, 20)).toContain(res.statusCode);
    }
    expect(calls).toEqual([]);
  });

  it("a base64 body works", async () => {
    const { handler } = fake();
    const res = await handler(post(Buffer.from(JSON.stringify({ lines: LINES })).toString("base64"), { isBase64Encoded: true }));
    expect(res.statusCode).toBe(200);
  });

  it("a Polly failure is a 502 that says nothing about why", async () => {
    const handler = audioHandler(async () => {
      throw new Error("AccessDenied: arn:aws:iam::000000000000:role/x");
    }, createCache());
    const res = await handler(post(JSON.stringify({ lines: LINES })));
    expect(res.statusCode).toBe(502);
    expect(res.body).not.toMatch(/arn:|AccessDenied|000000/);
  });

  it("is still Aditi, standard, hi-IN", () => {
    expect(POLLY_VOICE).toEqual({ VoiceId: "Aditi", Engine: "standard", LanguageCode: "hi-IN", OutputFormat: "mp3" });
  });
});

describe("nothing is logged or stored", () => {
  it("the audio files write nothing out and call no other service", () => {
    for (const f of ["backend/audio.ts", "audio/polly.ts"]) {
      const src = readFileSync(f, "utf8").replace(/^\s*\/\/.*$/gm, "");
      expect(src, f).not.toMatch(/console\.|process\.stdout|process\.stderr|XMLHttpRequest|localStorage|writeFile|client-dynamodb|client-s3|DynamoDBClient|S3Client/);
    }
  });
});
