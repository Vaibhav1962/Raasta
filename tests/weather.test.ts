import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import iata from "../data/iata.json";
import { handleMetar, upstreamFor } from "../web/metar-proxy";
import { departureMs, fetchWeather, pickReport, presentWeather, readVisibility, type MetarRow } from "../web/src/lib/weather";
import { icaoForCode } from "../web/src/lib/iata";

describe("visibility is read from the raw string, in metres", () => {
  it("reads the four digits after the wind", () => {
    expect(readVisibility("METAR VIDP 171400Z 26005KT 2700 HZ NSC 15/06 Q1016 NOSIG")).toEqual({ kind: "metres", metres: 2700 });
  });
  it("skips runway visual range groups that come after it", () => {
    expect(readVisibility("METAR VIDP 020600Z VRB02KT 1100 R28/1900 R27/1900 HZ NSC 21/14 Q1024 NOSIG")).toEqual({ kind: "metres", metres: 1100 });
  });
  it("skips a variable-wind group", () => {
    expect(readVisibility("METAR VIDP 311200Z 28010KT 250V310 0800 FG BKN001 08/07 Q1018")).toEqual({ kind: "metres", metres: 800 });
  });
  it("reads dense fog and 9999", () => {
    expect(readVisibility("METAR VIDP 311200Z 00000KT 0150 FG VV001 08/08 Q1018")).toEqual({ kind: "metres", metres: 150 });
    expect(readVisibility("METAR VABB 171400Z 24008KT 9999 NSC 30/20 Q1010 NOSIG")).toEqual({ kind: "metres", metres: 9999 });
  });
  it("says CAVOK as CAVOK, not as a number", () => {
    expect(readVisibility("METAR VABB 171400Z 24008KT CAVOK 30/20 Q1010 NOSIG")).toEqual({ kind: "cavok" });
  });
  it("gives up, rather than guessing, on a format it does not read", () => {
    expect(readVisibility("METAR KJFK 171400Z 24008KT 10SM FEW250 05/M02 A3010")).toEqual({ kind: "none" });
    expect(readVisibility("garbage")).toEqual({ kind: "none" });
    expect(readVisibility("")).toEqual({ kind: "none" });
  });
  it("ignores remarks", () => {
    expect(readVisibility("METAR VIDP 171400Z 26005KT 3000 HZ NOSIG RMK 1234 5678")).toEqual({ kind: "metres", metres: 3000 });
  });
});

const row = (hhmm: string, day = "17", raw = `METAR VIDP ${day}${hhmm}Z 26005KT 2700 HZ`): MetarRow => ({
  icaoId: "VIDP",
  name: "New Delhi/Gandhi Intl, DL, IN",
  rawOb: raw,
  obsTime: Date.parse(`2026-12-${day}T${hhmm.slice(0, 2)}:${hhmm.slice(2)}:00Z`) / 1000,
});

describe("which report is shown", () => {
  const rows = [row("1400"), row("1330"), row("1300")];
  it("with no target, the newest", () => expect(pickReport(rows, null)?.rawOb).toContain("171400Z"));
  it("with a target, the report nearest it, before or after; the earlier one when two are equally near", () => {
    expect(pickReport(rows, Date.parse("2026-12-17T13:40:00Z"))?.rawOb).toContain("171330Z");
    expect(pickReport(rows, Date.parse("2026-12-17T13:50:00Z"))?.rawOb).toContain("171400Z");
    expect(pickReport(rows, Date.parse("2026-12-17T13:30:00Z"))?.rawOb).toContain("171330Z");
    expect(pickReport(rows, Date.parse("2026-12-17T13:45:00Z"))?.rawOb).toContain("171330Z"); // equally near: the earlier
    expect(pickReport(rows, Date.parse("2026-12-17T12:00:00Z"))?.rawOb).toContain("171300Z");
    expect(pickReport([], Date.parse("2026-12-17T12:00:00Z"))).toBeNull();
  });
  it("reads a typed departure as Indian time", () => {
    expect(new Date(departureMs("2026-12-18T06:00")).toISOString()).toBe("2026-12-18T00:30:00.000Z");
    expect(departureMs("")).toBeNaN();
  });
});

describe("fetching", () => {
  const now = new Date("2026-12-17T14:12:00Z");
  const reply = (rows: unknown, ok = true) => vi.fn(async (_url: string) => ({ ok, json: async () => rows }) as unknown as Response);

  it("for a flight that has not left, asks for the latest and labels it that way", async () => {
    const f = reply([row("1400"), row("1330")]);
    const r = await fetchWeather({ icao: "VIDP", dep: "2026-12-18T06:00", now, fetchImpl: f as unknown as typeof fetch });
    expect(f.mock.calls[0]![0]).toBe("/api/metar?ids=VIDP&hours=3");
    expect(r.ok && r.evidence.basis).toBe("latest");
    expect(r.ok && r.evidence.visibility).toEqual({ kind: "metres", metres: 2700 });
    expect(r.ok && r.evidence.fetchedAt).toBe(now.toISOString());
  });

  it("for a flight that has left, asks for the hours around departure (to one hour after) and shows the report nearest it", async () => {
    const f = reply([row("0600", "16"), row("0630", "16"), row("0530", "16")]);
    const r = await fetchWeather({ icao: "VIDP", dep: "2026-12-16T11:40", now, fetchImpl: f as unknown as typeof fetch });
    // 11:40 IST is 06:10 UTC: the window ends at 07:10 UTC and the scheduled time is sent as "at"
    expect(f.mock.calls[0]![0]).toBe("/api/metar?ids=VIDP&hours=3&date=2026-12-16T07%3A10%3A00Z&at=2026-12-16T06%3A10%3A00Z");
    expect(r.ok && r.evidence.basis).toBe("at_departure");
    expect(r.ok && r.evidence.raw).toContain("160600Z");
    expect(r.ok && r.evidence.weather).toEqual(["haze"]);
  });

  it("reads present weather out of the raw report in words, and leaves out what it does not know", () => {
    expect(presentWeather("METAR VIDP 171400Z 26005KT 0200 FG VV001 10/10 Q1018")).toEqual(["fog"]);
    expect(presentWeather("METAR VIDP 171400Z 26005KT 0800 -RA BR SCT010")).toEqual(["light rain", "mist"]);
    expect(presentWeather("METAR VIDP 171400Z 26005KT 0300 BCFG")).toEqual(["patches of fog"]);
    expect(presentWeather("METAR VABB 171400Z 26005KT 3000 +TSRA")).toEqual(["heavy thunderstorm with rain"]);
    expect(presentWeather("METAR VIDP 171400Z 26005KT CAVOK 17/08 Q1020 NOSIG")).toEqual([]);
    expect(presentWeather("METAR VIDP 171400Z 26005KT 3000 HZ NOSIG RMK FG")).toEqual(["haze"]);
    expect(presentWeather("")).toEqual([]);
  });

  it("does not ask at all for an airport without a code, or for a flight older than the archive", async () => {
    const f = reply([]);
    expect(await fetchWeather({ icao: undefined, dep: "2026-12-18T06:00", now, fetchImpl: f as unknown as typeof fetch })).toEqual({ ok: false, why: "no_airport" });
    expect(await fetchWeather({ icao: "VIDP", dep: "2025-12-31T06:00", now, fetchImpl: f as unknown as typeof fetch })).toEqual({ ok: false, why: "too_old" });
    expect(f).not.toHaveBeenCalled();
  });

  it("says plainly when the service has no report, or cannot be reached", async () => {
    expect(await fetchWeather({ icao: "VIDP", dep: "2026-12-18T06:00", now, fetchImpl: reply([]) as unknown as typeof fetch })).toEqual({ ok: false, why: "no_report" });
    expect(await fetchWeather({ icao: "VIDP", dep: "2026-12-18T06:00", now, fetchImpl: reply([], false) as unknown as typeof fetch })).toEqual({ ok: false, why: "unavailable" });
    const boom = vi.fn(async () => {
      throw new Error("offline");
    });
    expect(await fetchWeather({ icao: "VIDP", dep: "2026-12-18T06:00", now, fetchImpl: boom as unknown as typeof fetch })).toEqual({ ok: false, why: "unavailable" });
  });

  it("ignores rows for another station", async () => {
    const other = { ...row("1400"), icaoId: "VABB" };
    expect(await fetchWeather({ icao: "VIDP", dep: "2026-12-18T06:00", now, fetchImpl: reply([other]) as unknown as typeof fetch })).toEqual({ ok: false, why: "no_report" });
  });
});

describe("the proxy only forwards what is allowed", () => {
  it("builds the upstream URL from a four-letter code, an hour count and an optional date", () => {
    expect(upstreamFor("ids=VIDP&hours=3")).toBe("https://aviationweather.gov/api/data/metar?ids=VIDP&format=json&hours=3");
    expect(upstreamFor("ids=VIDP&hours=3&date=2026-12-16T06%3A00%3A00Z")).toContain("date=2026-12-16T06%3A00%3A00Z");
  });
  it("refuses anything else: other parameters are dropped, odd values are refused", () => {
    expect(upstreamFor("ids=VIDP&hours=3&foo=bar")).not.toContain("foo");
    expect(upstreamFor("ids=vidp")).toBeNull();
    expect(upstreamFor("ids=VIDP,VABB")).toBeNull();
    expect(upstreamFor("ids=VIDP&hours=400")).toBeNull();
    expect(upstreamFor("ids=VIDP&date=yesterday")).toBeNull();
    expect(upstreamFor("")).toBeNull();
  });
  const call = async (url: string, method = "GET", up?: typeof fetch) => {
    const out = { status: 0, body: "", headers: {} as Record<string, string>, nexted: false };
    const res = { statusCode: 0, setHeader: (k: string, v: string) => void (out.headers[k] = v), end: (b?: string) => void ((out.body = b ?? ""), (out.status = res.statusCode)) };
    await handleMetar({ url, method }, res, () => void (out.nexted = true), up);
    return out;
  };
  it("passes other URLs on", async () => expect((await call("/something")).nexted).toBe(true));
  it("refuses a bad query and a non-GET", async () => {
    expect((await call("/api/metar?ids=bad")).status).toBe(400);
    expect((await call("/api/metar?ids=VIDP", "POST")).status).toBe(405);
  });
  it("sends only the allowed URL upstream, with no cookies or browser headers", async () => {
    const up = vi.fn(async (_url: string, _init?: { headers?: Record<string, string> }) => ({ ok: true, text: async () => "[]" }) as unknown as Response);
    const o = await call("/api/metar?ids=VIDP&hours=3", "GET", up as unknown as typeof fetch);
    expect(o.status).toBe(200);
    expect(up.mock.calls[0]![0]).toBe("https://aviationweather.gov/api/data/metar?ids=VIDP&format=json&hours=3");
    expect(Object.keys(up.mock.calls[0]![1]!.headers!)).toEqual(["User-Agent"]);
  });
  it("says so when the service fails", async () => {
    const up = vi.fn(async () => {
      throw new Error("down");
    });
    expect((await call("/api/metar?ids=VIDP", "GET", up as unknown as typeof fetch)).status).toBe(502);
  });
});

describe("airport codes", () => {
  it("every ICAO code is four letters and unique", () => {
    const codes = Object.values(iata.airports as Record<string, { icao?: string }>).flatMap((a) => (a.icao ? [a.icao] : []));
    expect(codes.length).toBeGreaterThan(30);
    for (const c of codes) expect(c).toMatch(/^V[A-Z]{3}$/);
    expect(new Set(codes).size).toBe(codes.length);
    expect(icaoForCode("del")).toBe("VIDP");
    expect(icaoForCode("PNQ")).toBeUndefined();
  });
});

describe("evidence is kept apart from the money", () => {
  it("the engine, the result view, the card and the letters never import the weather module", () => {
    const files = ["../rules/engine.ts", "../rules/cause.ts", "../web/src/lib/describe.ts", "../web/src/lib/card.ts", "../web/src/lib/letter.ts", "../web/src/lib/escalation.ts", "../web/src/lib/doNow.ts", "../web/src/lib/reasonRequest.ts", "../checker/check.ts"];
    for (const f of files) {
      const text = readFileSync(new URL(f, import.meta.url), "utf8");
      expect(text, f).not.toMatch(/from "\.{1,2}\/(lib\/)?(weather|cancelled|evidence)"/);
    }
    expect(readdirSync(new URL("../rules/", import.meta.url)).filter((n) => /weather|evidence|cancelled/.test(n))).toEqual([]);
  });
});
