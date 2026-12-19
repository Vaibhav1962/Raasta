// The page asking /decide, and falling back to the engine in the browser. The network is a fake.

import { describe, expect, it } from "vitest";
import { decide, defaultRules, type Decision, type Facts } from "../rules";
import { checkAnswer, DECIDE_WAIT_MS, decideRemote, DecideFailure } from "../web/src/lib/decideRemote";
import { passengerState, replayDays } from "../web/src/lib/replay";
import { runSample, sampleList } from "../web/src/lib/samples";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

const today = { y: 2026, m: 12, d: 17 };
const sample = runSample(sampleList()[0]!, today);
const facts: Facts = sample.facts;
const local: Decision = decide(facts, defaultRules);
const answer = (d: unknown, status = 200) => async () => new Response(JSON.stringify(d), { status });
const never = (_u: unknown, init?: RequestInit) => new Promise<Response>((_, rej) => init?.signal?.addEventListener("abort", () => rej(new Error("aborted"))));

describe("decideRemote", () => {
  it("sends the facts, and only the facts, as JSON by POST, and returns the server's decision", async () => {
    let sent: { url?: string; init?: RequestInit } = {};
    const d = await decideRemote("https://example.invalid/decide", facts, defaultRules, {
      fetchImpl: (async (url: string, init: RequestInit) => {
        sent = { url, init };
        return new Response(JSON.stringify(local));
      }) as never,
    });
    expect(sent.url).toBe("https://example.invalid/decide");
    expect(sent.init?.method).toBe("POST");
    expect((sent.init?.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
    expect(JSON.parse(sent.init?.body as string)).toEqual(JSON.parse(JSON.stringify(facts)));
    expect(d).toEqual(JSON.parse(JSON.stringify(local)));
  });

  it("the server's answer equals the browser engine's for every sample and replay (through this client)", async () => {
    const all = [
      ...sampleList().map((s) => runSample(s, today)),
      ...replayDays().flatMap((day) => day.passengers.map((p) => passengerState(day, p))),
    ];
    for (const st of all) {
      const d = await decideRemote("x", st.facts, defaultRules, { fetchImpl: answer(st.decision) as never });
      expect(d).toEqual(JSON.parse(JSON.stringify(st.decision)));
    }
  });

  it("accepts a Rejection, which is an answer too", async () => {
    const f = { event: "cancellation", airline: "IndiGo", flightNumber: "6E 1" } as Facts;
    const rejection = decide(f, defaultRules);
    expect(rejection.status).toBe("rejected");
    expect(await decideRemote("x", f, defaultRules, { fetchImpl: answer(rejection) as never })).toEqual(rejection);
  });

  it("fails, so the browser engine is used, on an error status, a non-JSON body, an unreachable server and a timeout", async () => {
    const attempts: [string, typeof fetch][] = [
      ["502", answer({ error: "x" }, 502) as never],
      ["403", answer({ message: "Forbidden" }, 403) as never],
      ["html", (async () => new Response("<html>", { status: 200 })) as never],
      ["network", (async () => { throw new TypeError("Failed to fetch"); }) as never],
    ];
    for (const [name, fetchImpl] of attempts) await expect(decideRemote("x", facts, defaultRules, { fetchImpl }), name).rejects.toBeInstanceOf(DecideFailure);
    await expect(decideRemote("x", facts, defaultRules, { fetchImpl: never as never, timeoutMs: 20 })).rejects.toBeInstanceOf(DecideFailure);
    expect(DECIDE_WAIT_MS).toBeLessThanOrEqual(10_000);
  });

  it("an abort from the caller is a failure too, quickly", async () => {
    const c = new AbortController();
    const p = decideRemote("x", facts, defaultRules, { fetchImpl: never as never, signal: c.signal });
    c.abort();
    await expect(p).rejects.toBeInstanceOf(DecideFailure);
  });
});

describe("an answer is used only if it can be trusted", () => {
  it("a different rules version is refused", () => {
    expect(() => checkAnswer({ ...JSON.parse(JSON.stringify(local)), rulesVersion: "something-else" }, facts, defaultRules)).toThrow(/rules version/);
  });
  it("a decision for a different event is refused", () => {
    expect(() => checkAnswer({ ...JSON.parse(JSON.stringify(local)), event: "delay" }, facts, defaultRules)).toThrow();
  });
  it("things that are not a decision are refused", () => {
    for (const v of [null, 5, "ok", [], {}, { status: "ok" }, { status: "ok", rulesVersion: defaultRules._meta.rules_version }, { status: "rejected", rulesVersion: defaultRules._meta.rules_version }]) {
      expect(() => checkAnswer(v, facts, defaultRules), JSON.stringify(v)).toThrow(DecideFailure);
    }
  });
});

describe("the label", () => {
  it("says which one answered, in English and Hindi, and for the fallback says the AWS function did not answer", () => {
    for (const k of ["server", "browser", "fallback"] as const) {
      expect(en.result.source[k].length).toBeGreaterThan(5);
      expect(hi.result.source[k].length).toBeGreaterThan(5);
    }
    expect(en.result.source.server).toMatch(/AWS function/);
    expect(hi.result.source.server).toMatch(/AWS/);
    expect(en.result.source.browser).toMatch(/browser/);
    expect(en.result.source.fallback).toMatch(/browser/);
    expect(en.result.source.fallback).toMatch(/did not answer/);
    expect(new Set(Object.values(en.result.source)).size).toBe(3);
  });
});
