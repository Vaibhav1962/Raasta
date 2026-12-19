// The page's side of the claim ladder: what the client sends (only a code, a rung, an id and one word), that it never
// throws, that nothing starts without the passenger's click or without the server's addresses, and the demo badge.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import airlines from "../data/airlines.json";
import { AIRLINE_CODES, asServerClaim, dueText, ladderApi, LADDER_STAGES, WORD_FOR_REPLY, type LadderUrls } from "../web/src/lib/ladderApi";
import { STEP_ORDER } from "../web/src/lib/ladder";
import { fill } from "../web/src/lib/format";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";
import { STAGES } from "../backend/claims";

const ID = "AAAAAAAAAAAAAAAAAAAAAA";
const URLS: LadderUrls = { create: "https://c.example/", read: "https://r.example/", start: "https://s.example/", event: "https://e.example/" };
const read = (p: string) => readFileSync(p, "utf8");

interface Call {
  url: string;
  method: string;
  body: unknown;
}
function server(answer: (c: Call) => { status: number; body?: unknown } | Error) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const call = { url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call);
    const a = answer(call);
    if (a instanceof Error) throw a;
    return new Response(a.body === undefined ? "" : JSON.stringify(a.body), { status: a.status });
  }) as unknown as typeof fetch;
  return { calls, api: ladderApi(URLS, fetchImpl, 200) };
}
const CLAIM = { claimId: ID, airline: "6E", stage: "nodal_officer", createdAt: "2026-12-19T06:00:00Z", nextStepAt: "2026-12-19T06:00:10Z", cases: {}, expiresAt: 1813215408 };

describe("the client's calls", () => {
  it("start: creates the record from the airline's code and the rung, then starts its ladder with the id, and nothing else", async () => {
    const { api, calls } = server((c) => (c.url === URLS.create ? { status: 201, body: { claimId: ID } } : { status: 202, body: { started: true } }));
    expect(await api.start("IndiGo", "customer_care")).toBe(ID);
    expect(calls).toEqual([
      { url: URLS.create, method: "POST", body: { airline: "6E", stage: "customer_care" } },
      { url: URLS.start, method: "POST", body: { claimId: ID } },
    ]);
  });

  it("start: an airline with no code makes no call; a failed create or start gives null, never an error", async () => {
    const none = server(() => ({ status: 500 }));
    expect(await none.api.start("Some Airways", "customer_care")).toBeNull();
    expect(none.calls).toHaveLength(0);
    expect(await server(() => ({ status: 500 })).api.start("IndiGo", "customer_care")).toBeNull();
    expect(await server(() => new Error("offline")).api.start("IndiGo", "customer_care")).toBeNull();
    expect(await server((c) => (c.url === URLS.create ? { status: 201, body: { claimId: "short" } } : { status: 202 })).api.start("IndiGo", "customer_care")).toBeNull();
    expect(await server((c) => (c.url === URLS.create ? { status: 201, body: { claimId: ID } } : { status: 503 })).api.start("Air India", "customer_care")).toBeNull();
  });

  it("event: the id and one word of four, nothing else; true only when accepted", async () => {
    const ok = server(() => ({ status: 202, body: { accepted: true } }));
    for (const w of ["sent", "paid", "refused", "more_info"] as const) expect(await ok.api.event(ID, w)).toBe(true);
    expect(ok.calls.map((c) => c.body)).toEqual(["sent", "paid", "refused", "more_info"].map((event) => ({ claimId: ID, event })));
    expect(await server(() => ({ status: 409 })).api.event(ID, "paid")).toBe(false);
    expect(await server(() => new Error("offline")).api.event(ID, "paid")).toBe(false);
    const bad = server(() => ({ status: 202 }));
    expect(await bad.api.event("not-an-id", "paid")).toBe(false);
    expect(bad.calls).toHaveLength(0);
  });

  it("read: keeps the public fields it uses, and ignores anything odd", async () => {
    const { api, calls } = server(() => ({ status: 200, body: { ...CLAIM, wait: { token: "SECRET" }, extra: 1 } }));
    const got = await api.read(ID);
    expect(got).toEqual({ claimId: ID, airline: "6E", stage: "nodal_officer", createdAt: CLAIM.createdAt, expiresAt: CLAIM.expiresAt, nextStepAt: CLAIM.nextStepAt });
    expect(JSON.stringify(got)).not.toContain("SECRET");
    expect(calls[0]).toEqual({ url: `${URLS.read}?id=${ID}`, method: "GET", body: undefined });
    for (const body of [null, "x", {}, { ...CLAIM, stage: "court" }, { ...CLAIM, claimId: "x" }, { ...CLAIM, expiresAt: "soon" }]) expect(asServerClaim(body)).toBeNull();
    expect(asServerClaim({ ...CLAIM, nextStepAt: "tomorrow" })).not.toHaveProperty("nextStepAt");
    expect(await server(() => ({ status: 404 })).api.read(ID)).toBeNull();
    expect(await server(() => new Error("x")).api.read(ID)).toBeNull();
  });

  it("demo: true only when the server says so, and it sends nothing", async () => {
    const yes = server(() => ({ status: 200, body: { demo: true } }));
    expect(await yes.api.demo()).toBe(true);
    expect(yes.calls).toEqual([{ url: URLS.start, method: "GET", body: undefined }]);
    expect(await server(() => ({ status: 200, body: { demo: false } })).api.demo()).toBe(false);
    expect(await server(() => ({ status: 200, body: { demo: "true" } })).api.demo()).toBe(false);
    expect(await server(() => ({ status: 500 })).api.demo()).toBe(false);
    expect(await server(() => new Error("x")).api.demo()).toBe(false);
  });

  it("a call that never answers is cut off", async () => {
    const hang = (async (_u: string, init: RequestInit) => new Promise((_, rej) => init.signal!.addEventListener("abort", () => rej(new Error("aborted"))))) as unknown as typeof fetch;
    expect(await ladderApi(URLS, hang, 20).demo()).toBe(false);
  });
});

describe("what the client knows", () => {
  it("every airline in the directory has a code, and the rungs are the ladder's", () => {
    for (const a of airlines.airlines) expect(AIRLINE_CODES[a.name], a.name).toMatch(/^[A-Z0-9]{2}$/);
    expect([...LADDER_STAGES]).toEqual([...STEP_ORDER]);
    expect([...LADDER_STAGES]).toEqual([...STAGES]);
  });

  it("the reply buttons map to the server's words", () => {
    expect(WORD_FOR_REPLY).toEqual({ paid: "paid", refused: "refused", more_info: "more_info" });
  });

  it("times are India's: the day, or to the second in demo", () => {
    expect(dueText("2026-12-19T06:00:10Z", "en", true)).toBe("11:30:10");
    expect(dueText("2026-12-18T20:00:00Z", "en", false)).toMatch(/19/);
    expect(dueText("2026-12-19T06:00:10Z", "hi", false)).toMatch(/2026/);
  });
});

describe("the page", () => {
  const claim = read("web/src/screens/Claim.tsx");
  const follow = read("web/src/screens/Followup.tsx");
  const panel = read("web/src/ui/LadderPanel.tsx");
  const api = read("web/src/lib/ladderApi.ts");

  it("starts the server record only when she says she sent the letter, only with the server's addresses, and never for a sample", () => {
    expect(claim).toMatch(/const recorded = \(\) => \{[\s\S]*if \(LADDER_API && !sample\) void LADDER_API\.start\(form\.airline, "customer_care"\)/);
    expect(claim.match(/LADDER_API\.start/g)).toHaveLength(1);
    expect(follow).not.toMatch(/LADDER_API\.start/);
    expect(panel).not.toMatch(/\.start\(/);
  });

  it("sends a word only from the two buttons she presses, and only the word", () => {
    expect(follow.match(/LADDER_API\.event\(/g)).toHaveLength(2);
    expect(follow).toMatch(/const reply = \(outcome: Reply\["outcome"\]\) => \{[\s\S]*LADDER_API\.event\(serverClaimId, WORD_FOR_REPLY\[outcome\]\)/);
    expect(follow).toMatch(/const sentNext = \(key: StepKey\) => \{[\s\S]*LADDER_API\.event\(serverClaimId, "sent"\)/);
    expect(panel).not.toMatch(/\.event\(/);
  });

  it("the client's calls carry no letter text, name, email, flight number, reason or pasted reply", () => {
    const calls = [...api.matchAll(/post\(urls\.\w+, (\{[^}]*\})\)/g)].map((m) => m[1]);
    expect(calls).toEqual(["{ airline: code, stage }", "{ claimId: id }", "{ claimId, event: word }"]);
    const code = api.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, ""); // the code, without its comments
    expect(code).not.toMatch(/\b(name|email|reason|flightNumber|message|letter|reply)\b\s*[:,}]/);
    expect(code).not.toMatch(/localStorage|document\.cookie|navigator\./);
  });

  it("never sends anything on its own: no timers or sends in the client, and the panel only reads", () => {
    expect(api).not.toMatch(/setInterval|setTimeout\([^)]*post/);
    expect(panel).toMatch(/LADDER_API!\.read\(claimId\)/);
    expect(panel).toMatch(/LADDER_API\.demo\(\)/);
    expect(panel).toMatch(/const timer = demo \? window\.setInterval\(read, POLL_MS\) : undefined;/); // polling only in demo
    for (const f of [claim, follow, panel, api]) expect(f).not.toMatch(/mailto:|window\.location\.href = .*ladder/i);
  });

  it("shows the badge whenever the server reports demo, in both languages", () => {
    expect(panel).toMatch(/\{demo && \(\s*<p className="ladder__demo" role="status">\s*\{f\.demoBadge\}/);
    expect(en.follow.demoBadge).toBe("Demo timing: waits are 10 seconds");
    expect(hi.follow.demoBadge).toMatch(/डेमो/);
    expect(hi.follow.demoBadge).toMatch(/10/);
  });

  it("the record line fills in both languages, with the same placeholders", () => {
    for (const s of [en, hi]) {
      const line = fill(s.follow.record, { n: 2, step: "Nodal officer", date: "11:30:10" });
      expect(line).not.toMatch(/\{/);
      expect(line).toContain("11:30:10");
      expect(fill(s.follow.recordNoNext, { n: 5, step: "x" })).not.toMatch(/\{/);
    }
    expect(en.follow.record.match(/\{\w+\}/g)?.sort()).toEqual(hi.follow.record.match(/\{\w+\}/g)?.sort());
    expect(en.follow.recordNoNext.match(/\{\w+\}/g)?.sort()).toEqual(hi.follow.recordNoNext.match(/\{\w+\}/g)?.sort());
  });

  it("the page's addresses are the four, set at build; without them nothing is shown or sent", () => {
    expect(api).toMatch(/VITE_CLAIM_CREATE_URL && env\.VITE_CLAIM_READ_URL && env\.VITE_LADDER_START_URL && env\.VITE_LADDER_EVENT_URL/);
    expect(panel).toMatch(/if \(!LADDER_API\) return null;/);
    const example = read("web/.env.example");
    for (const k of ["VITE_CLAIM_CREATE_URL", "VITE_CLAIM_READ_URL", "VITE_LADDER_START_URL", "VITE_LADDER_EVENT_URL"]) expect(example, k).toContain(`${k}=`);
  });

  it("uses square corners and existing tokens only", () => {
    const css = read("web/src/screens/claim.css");
    const mine = css.slice(css.indexOf("/* Praapya's own record of the claim"));
    expect(mine.length).toBeGreaterThan(100);
    expect(mine).not.toMatch(/border-radius|box-shadow|#[0-9a-f]{3,6}\b/i);
  });
});
