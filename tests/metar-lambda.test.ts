// The hosted weather function (backend/metar.ts): a closed list of airports, strict patterns, a short timeout, the CORS
// list, four fields out, and no way to change an amount.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import iata from "../data/iata.json";
import { upstreamFor as devUpstream } from "../web/metar-proxy";
import { AIRPORTS, metarHandler, slim, UPSTREAM_TIMEOUT_MS, upstreamFor } from "../backend/metar";
import { allowedOrigins } from "../infra/lib/origins";
import { synthBackend } from "../infra/lib/synth";
import { isWeatherCase, metarEndpoint, weatherLookupAvailable, WEATHER_SOURCE } from "../web/src/lib/weather";
import { runMessage } from "../web/src/lib/pipeline";
import { hi } from "../web/src/strings/hi";
import { en } from "../web/src/strings/en";

const NOW = new Date("2026-12-19T12:00:00Z");
const get = (q: Record<string, string>, method = "GET") => ({ requestContext: { http: { method } }, queryStringParameters: q });
const row = (extra: object = {}) => ({ icaoId: "VIDP", name: "Delhi/Indira Gandhi Intl, DL, IN", rawOb: "VIDP 190600Z 00000KT 0200 FG", obsTime: 1_766_124_000, extra: "x", lat: 28.5, ...extra });

describe("the closed list of airports", () => {
  it("is the ICAO codes in data/iata.json, nothing else", () => {
    const codes = Object.values(iata.airports as Record<string, { icao?: string }>).flatMap((a) => (a.icao ? [a.icao] : []));
    expect([...AIRPORTS].sort()).toEqual([...codes].sort());
    expect(AIRPORTS.size).toBeGreaterThan(30);
    expect(AIRPORTS.has("VIDP")).toBe(true);
  });
  it("an airport not on it, or a malformed code, never reaches the weather service", async () => {
    const f = vi.fn();
    for (const ids of ["EGLL", "KJFK", "VAPO", "vidp", "VIDPX", "VID", "VIDP,VABB", "VIDP&x=1", "", "../x"]) {
      const out = await metarHandler(f as unknown as typeof fetch, () => NOW)(get({ ids }));
      expect(out.statusCode, ids).toBe(400);
    }
    expect((await metarHandler(f as unknown as typeof fetch, () => NOW)(get({}))).statusCode).toBe(400);
    expect(f).not.toHaveBeenCalled();
  });
});

describe("the request it sends", () => {
  it("is the dev proxy's own query for the same input, and carries only the airport, the format, the hours and the date", () => {
    for (const q of ["ids=VIDP", "ids=VABB&hours=3", "ids=VIDP&hours=6&date=2026-12-18T06:00:00Z"]) {
      const o = Object.fromEntries(new URLSearchParams(q));
      expect(upstreamFor(o, NOW)).toBe(devUpstream(q));
    }
    const u = new URL(upstreamFor({ ids: "VIDP", hours: "3", date: "2026-12-18T06:00:00Z" }, NOW)!);
    expect(u.origin + u.pathname).toBe("https://aviationweather.gov/api/data/metar");
    expect([...u.searchParams.keys()].sort()).toEqual(["date", "format", "hours", "ids"]);
  });
  it("refuses a bad hour count and a date that is not a UTC time, is older than 30 days, or is more than a day ahead", () => {
    for (const hours of ["0", "7", "x", "3.5", "03"]) expect(upstreamFor({ ids: "VIDP", hours }, NOW), hours).toBeNull();
    for (const date of ["2026-12-18", "yesterday", "2026-12-18T06:00:00+05:30", "2026-11-01T00:00:00Z", "2026-12-21T12:00:00Z", "2026-13-40T00:00:00Z"]) expect(upstreamFor({ ids: "VIDP", date }, NOW), date).toBeNull();
    expect(upstreamFor({ ids: "VIDP", date: "2026-12-01T00:00:00Z" }, NOW)).not.toBeNull();
  });
  it("sends no header of the caller's, and is cut off after a few seconds", async () => {
    const f = vi.fn(async () => new Response("[]"));
    await metarHandler(f as unknown as typeof fetch, () => NOW)({ ...get({ ids: "VIDP" }), headers: { cookie: "a=b", authorization: "x", "x-forwarded-for": "1.2.3.4" } });
    const [, init] = f.mock.calls[0] as unknown as [string, { headers: Record<string, string>; signal: AbortSignal }];
    expect(Object.keys(init.headers)).toEqual(["user-agent"]);
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(UPSTREAM_TIMEOUT_MS).toBeLessThanOrEqual(5000);
  });
});

describe("what it answers", () => {
  it("GET only", async () => {
    for (const m of ["POST", "PUT", "DELETE", ""]) expect((await metarHandler(vi.fn() as unknown as typeof fetch)(get({ ids: "VIDP" }, m))).statusCode, m).toBe(405);
  });
  it("one report, for the airport asked about: the four fields, the visibility and the weather read from it, and nothing the service added", async () => {
    const body = JSON.stringify([row(), row({ icaoId: "VABB" }), row({ rawOb: 5 }), { not: "a report" }, null]);
    const out = await metarHandler((async () => new Response(body)) as unknown as typeof fetch, () => NOW)(get({ ids: "VIDP" }));
    expect(out.statusCode).toBe(200);
    expect(JSON.parse(out.body)).toEqual([{ icaoId: "VIDP", name: "Delhi/Indira Gandhi Intl, DL, IN", rawOb: "VIDP 190600Z 00000KT 0200 FG", obsTime: 1_766_124_000, visibility: { kind: "metres", metres: 200 }, weather: ["fog"] }]);
    expect(out.headers["cache-control"]).toBe("public, max-age=60");
    expect(slim("not json", "VIDP")).toEqual([]);
    expect(slim('{"a":1}', "VIDP")).toEqual([]);
  });
  it("with the scheduled time (at), the report nearest it, before or after; without it, the newest", async () => {
    const t0 = NOW.getTime() / 1000 - 7200; // two hours before the (fixed) clock
    const rows = [row({ obsTime: t0 }), row({ obsTime: t0 + 1800, rawOb: "VIDP 190630Z 00000KT 0400 FG" }), row({ obsTime: t0 + 3600, rawOb: "VIDP 190700Z 00000KT 0800 BR" })];
    const call = async (q: Record<string, string>) => JSON.parse((await metarHandler((async () => new Response(JSON.stringify(rows))) as unknown as typeof fetch, () => NOW)(get({ ids: "VIDP", ...q }))).body)[0];
    const iso = (s: number) => new Date(s * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
    expect((await call({ at: iso(t0 + 1700) })).obsTime).toBe(t0 + 1800); // a report just after the scheduled time is nearer than one well before it
    expect((await call({ at: iso(t0 + 100) })).obsTime).toBe(t0);
    expect((await call({ at: iso(t0 + 3000) })).weather).toEqual(["mist"]);
    expect((await call({})).obsTime).toBe(t0 + 3600);
  });
  it("an at that is not a UTC time, is older than 30 days or is a day ahead is refused", async () => {
    for (const at of ["2026-12-18", "soon", "2026-11-01T00:00:00Z", "2026-12-21T12:00:00Z"]) expect((await metarHandler(vi.fn() as unknown as typeof fetch, () => NOW)(get({ ids: "VIDP", at }))).statusCode, at).toBe(400);
  });
  it("a service that fails, answers badly or hangs is a plain 502 with no detail, and nothing is logged", async () => {
    const log = vi.spyOn(console, "log");
    const err = vi.spyOn(console, "error");
    for (const f of [async () => new Response("no", { status: 500 }), async () => { throw new Error("boom: secret detail"); }]) {
      const out = await metarHandler(f as unknown as typeof fetch, () => NOW)(get({ ids: "VIDP" }));
      expect(out.statusCode).toBe(502);
      expect(out.body).not.toContain("secret");
    }
    expect(log).not.toHaveBeenCalled();
    expect(err).not.toHaveBeenCalled();
    expect(readFileSync("backend/metar.ts", "utf8")).not.toMatch(/console\./);
    vi.restoreAllMocks();
  });
});

describe("the deployed function", () => {
  const t = synthBackend();
  const fn = Object.entries(t.Resources).find(([k, r]) => r.Type === "AWS::Lambda::Function" && k.startsWith("Metar"))?.[1];

  it("exists with a 6-second timeout and 128 MB, and no secret or address in its environment", () => {
    expect(fn).toBeDefined();
    expect(fn!.Properties).toMatchObject({ Timeout: 6, MemorySize: 128, Runtime: "nodejs24.x" });
    expect(fn!.Properties).not.toHaveProperty("Environment");
  });
  it("has a function URL for GET only, with the CORS list of the other functions (the dev origins and the site's)", () => {
    const urls = Object.entries(t.Resources).filter(([k, r]) => r.Type === "AWS::Lambda::Url" && k.startsWith("Metar"));
    expect(urls).toHaveLength(1);
    const p = urls[0]![1].Properties as { AuthType: string; Cors: { AllowOrigins: string[]; AllowMethods: string[]; AllowHeaders: string[] } };
    expect(p.AuthType).toBe("NONE");
    expect(p.Cors.AllowMethods).toEqual(["GET"]);
    expect(p.Cors.AllowOrigins).toEqual(allowedOrigins());
    expect(p.Cors.AllowOrigins).toContain("https://praapya.amplify.app");
    expect(p.Cors.AllowOrigins).not.toContain("*");
  });
  it("its role can write its own log group and nothing else", () => {
    const role = Object.entries(t.Resources).find(([k, r]) => r.Type === "AWS::IAM::Role" && k.startsWith("MetarRole"));
    expect(role).toBeDefined();
    const policies = Object.entries(t.Resources).filter(([k, r]) => r.Type === "AWS::IAM::Policy" && k.startsWith("MetarRole"));
    const actions = policies.flatMap(([, r]) => ((r.Properties as { PolicyDocument: { Statement: { Action: string | string[] }[] } }).PolicyDocument.Statement.flatMap((s) => s.Action)));
    expect(actions.sort()).toEqual(["logs:CreateLogStream", "logs:PutLogEvents"]);
  });
  it("has a reserved-concurrency cap only where the account allows one (this account's quota does not): off unless PRAAPYA_METAR_RESERVED is set", () => {
    expect(fn!.Properties).not.toHaveProperty("ReservedConcurrentExecutions");
    expect(readFileSync("infra/lib/backend-stack.ts", "utf8")).toContain("PRAAPYA_METAR_RESERVED");
  });
});

describe("the page's side", () => {
  it("uses the function's address when VITE_METAR_URL is set, and the dev route otherwise", () => {
    expect(weatherLookupAvailable({ VITE_METAR_URL: "https://example.invalid/" })).toBe(true);
    expect(weatherLookupAvailable({})).toBe(false);
    expect(weatherLookupAvailable({ DEV: true })).toBe(true);
    expect(metarEndpoint({ VITE_METAR_URL: "https://example.invalid/" })).toBe("https://example.invalid/");
    expect(metarEndpoint({})).toBe("/api/metar");
  });
});

describe("evidence only: nothing that decides an amount can read it", () => {
  const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(`${dir}/${n}`).isDirectory() ? (n === "node_modules" ? [] : files(`${dir}/${n}`)) : /\.(ts|tsx)$/.test(n) ? [`${dir}/${n}`] : []));
  it("no file in the rules engine, the checker or the decide function imports the weather function or the weather client", () => {
    for (const f of [...files("rules"), ...files("checker"), "backend/decide.ts", "backend/claims.ts", "backend/ladder-api.ts"]) {
      expect(readFileSync(f, "utf8"), f).not.toMatch(/from "[^"]*(?:backend\/)?metar"|from "[^"]*lib\/weather"|VITE_METAR_URL/);
    }
  });
  it("in the page, only the weather block (ui/Evidence.tsx), the result screen that shows it and the privacy screen's list import the weather client, and none of the amount, card or letter code does", () => {
    const users = files("web/src").filter((f) => /from "(?:\.\.?\/)+(?:lib\/)?weather"/.test(readFileSync(f, "utf8")));
    // Privacy.tsx asks only whether a lookup exists (to list it); it never reads a report.
    expect(users.sort()).toEqual(["web/src/screens/Privacy.tsx", "web/src/screens/Result.tsx", "web/src/ui/Evidence.tsx"]);
    const result = readFileSync("web/src/screens/Result.tsx", "utf8");
    expect(result).toMatch(/import \{[^}]*isFogCase[^}]*\} from "\.\.\/lib\/weather"|from "\.\.\/lib\/weather"/);
  });
  it("what the weather function returns is not an input of the engine: the engine's facts have no weather field", () => {
    const facts = readFileSync("rules/types.ts", "utf8");
    expect(facts).not.toMatch(/weather|metar|visibility|rawOb/i);
  });
});

describe("the weather block: shown when the reason is weather or fog, credited, and never part of a decision", () => {
  const ctx = { arrival: "2026-12-21T09:00", told: "2026-12-20T10:00", contact: "yes" as const, checkedIn: "yes" as const };
  const today = { y: 2026, m: 12, d: 19 };
  const decide = (reason: string) => {
    const r = runMessage(`IndiGo: Flight 6E 1101 DEL-BOM on 21 Dec, scheduled 02:10, is cancelled due to ${reason}.`, today, ctx);
    if (r.decision.status !== "ok") throw new Error("not ok");
    return r.decision;
  };
  it("weather, fog, meteorological conditions, and the same in Hindi and Hinglish, are weather cases; other reasons are not", () => {
    for (const r of ["bad weather", "dense fog", "meteorological conditions", "kharab mausam", "घने कोहरे", "मौसम खराब"]) expect(isWeatherCase(decide(r)), r).toBe(true);
    for (const r of ["operational reasons", "technical reasons", "crew shortage", "air traffic control"]) expect(isWeatherCase(decide(r)), r).toBe(false);
  });
  it("is credited to aviationweather.gov (NOAA/NWS), in both languages, on the block itself", () => {
    expect(WEATHER_SOURCE.name).toBe("aviationweather.gov (NOAA/NWS)");
    expect(en.evidence.weather.credit).toMatch(/aviationweather\.gov/);
    expect(en.evidence.weather.credit).toMatch(/NOAA/);
    expect(en.evidence.weather.credit).toMatch(/NWS|National Weather Service/);
    expect(hi.evidence.weather.credit).toMatch(/aviationweather\.gov/);
    expect(readFileSync("web/src/ui/Evidence.tsx", "utf8")).toContain("{w.credit}");
    expect(readFileSync("web/src/ui/Evidence.tsx", "utf8")).toContain("WEATHER_SOURCE.name");
  });
  it("the decision is the same object with or without weather: it is read from, never written to, and nothing downstream takes a report", () => {
    const d = decide("dense fog");
    const before = JSON.stringify(d);
    isWeatherCase(d);
    expect(JSON.stringify(d)).toBe(before);
    // the evidence component and the fetch take an airport and a time, never an outcome or an amount
    const ev = readFileSync("web/src/ui/Evidence.tsx", "utf8");
    expect(ev).toMatch(/interface Props \{\s*\/\*\*[^*]*\*\/\s*icao: string \| undefined;\s*\/\*\*[^*]*\*\/\s*dep: string;\s*\/\*\*[^*]*\*\/\s*available\?: boolean;\s*\}/);
    expect(readFileSync("web/src/screens/Result.tsx", "utf8")).toMatch(/<WeatherEvidence icao=\{icaoForCode\(fromCode\)\} dep=\{form\.dep\} \/>/);
    // no amount, letter, card or description module imports anything that holds a report
    for (const f of ["letter", "card", "describe", "doNow", "escalation", "reasonRequest", "decides", "form", "pipeline"]) {
      expect(readFileSync(`web/src/lib/${f}.ts`, "utf8"), f).not.toMatch(/from "\.\/weather"|presentWeather|readVisibility|fetchWeather|rawOb/);
    }
  });
});
