// Airport weather as evidence: a raw METAR from aviationweather.gov, shown as labelled facts.
// Nothing here is imported by the rules engine, the result view or the letters, so a weather report
// can never change an entitlement or an amount. The visibility is read from the raw string, never
// from a field the service computed, so what is shown can be checked against the line above it.

import type { Outcome } from "../../../rules";

/** A fog case is one where the engine matched the word "fog" in the reason the airline gave. */
export const isFogCase = (o: Outcome): boolean => o.derived.cause.matched.some((m) => /\bfog\b/i.test(m.phrase));

/** "17 Dec 2026, 19:30 IST" and "14:00 UTC" for one instant. */
export function fmtIstUtc(iso: string, lang: "en" | "hi"): { ist: string; utc: string } {
  const d = new Date(iso);
  const ist = new Intl.DateTimeFormat(lang === "hi" ? "hi-IN" : "en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  const utc = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  return { ist: `${ist} IST`, utc: `${utc} UTC` };
}

export const WEATHER_SOURCE = { name: "NOAA Aviation Weather Center", url: (icao: string) => `https://aviationweather.gov/data/metar/?ids=${icao}` };

/**
 * Whether this build has a weather lookup. In development it is the dev server's own /api/metar (web/metar-proxy.ts); on
 * the hosted site it is the weather function (backend/metar.ts) when its address is set (VITE_METAR_URL). A static host
 * has no /api/metar of its own, so with neither the call would only fail: there the page says the lookup is not available
 * instead of showing a failure.
 */
export function weatherLookupAvailable(env: WeatherEnv | undefined = viteEnv): boolean {
  return env?.DEV === true || Boolean(env?.VITE_METAR_URL);
}

interface WeatherEnv {
  DEV?: boolean;
  VITE_METAR_URL?: string;
}
const viteEnv = (import.meta as unknown as { env?: WeatherEnv }).env;

/** Where the lookup is: the hosted function (VITE_METAR_URL, the backend stack's MetarEndpoint output) when set, else the dev server's own /api/metar. */
export function metarEndpoint(env: WeatherEnv | undefined = viteEnv): string {
  return env?.VITE_METAR_URL || "/api/metar";
}

/** The service keeps 30 days of archive; one day of margin. */
export const ARCHIVE_DAYS = 29;

export type Visibility = { kind: "metres"; metres: number } | { kind: "cavok" } | { kind: "none" };

const WIND = /^(?:\d{3}|VRB)\d{2,3}(?:G\d{2,3})?(?:KT|MPS|KMH)$/;
const VARIABLE_WIND = /^\d{3}V\d{3}$/;

/**
 * Prevailing visibility from a raw METAR, in metres. Reads the group that follows the wind (and the
 * variable-wind group, when there is one): four digits, or CAVOK. Anything else (a US-style "10SM", a
 * report with no wind group, a remark) gives { kind: "none" }, which the screen says in words.
 */
export function readVisibility(raw: string): Visibility {
  const body = raw.split(/\bRMK\b/)[0]!.trim();
  const tokens = body.split(/\s+/);
  const w = tokens.findIndex((t) => WIND.test(t));
  if (w < 0) return { kind: "none" };
  let i = w + 1;
  if (tokens[i] && VARIABLE_WIND.test(tokens[i]!)) i += 1;
  const t = tokens[i];
  if (!t) return { kind: "none" };
  if (t === "CAVOK") return { kind: "cavok" };
  if (/^\d{4}$/.test(t)) return { kind: "metres", metres: Number(t) };
  return { kind: "none" };
}

export interface MetarRow {
  icaoId: string;
  name: string;
  rawOb: string;
  /** Seconds since the epoch, UTC. */
  obsTime: number;
}

export interface WeatherEvidence {
  icao: string;
  station: string;
  raw: string;
  observedAt: string;
  visibility: Visibility;
  /** "at_departure": the newest report at or before the scheduled departure. "latest": the newest report there is. */
  basis: "at_departure" | "latest";
  fetchedAt: string;
}

export type WeatherResult =
  | { ok: true; evidence: WeatherEvidence }
  | { ok: false; why: "no_airport" | "too_old" | "no_report" | "unavailable" };

/** Scheduled departure typed as local time at an Indian airport (IST, UTC+5:30), as an epoch in ms. */
export function departureMs(localIso: string): number {
  const m = localIso.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  return m ? Date.parse(`${m[1]}T${m[2]}:00+05:30`) : NaN;
}

/** The newest report at or before `atMs`; with no target, the newest report. */
export function pickReport(rows: MetarRow[], atMs: number | null): MetarRow | null {
  const ok = rows.filter((r) => typeof r.rawOb === "string" && typeof r.obsTime === "number" && (atMs === null || r.obsTime * 1000 <= atMs));
  ok.sort((a, b) => b.obsTime - a.obsTime);
  return ok[0] ?? null;
}

interface FetchArgs {
  icao: string | undefined;
  /** Scheduled departure, local time "YYYY-MM-DDTHH:mm". */
  dep: string;
  now?: Date;
  fetchImpl?: typeof fetch;
}

/** Asks this app's own /api/metar, which forwards the airport code and nothing else to the weather service. */
export async function fetchWeather({ icao, dep, now = new Date(), fetchImpl = fetch }: FetchArgs): Promise<WeatherResult> {
  if (!icao) return { ok: false, why: "no_airport" };
  const depMs = departureMs(dep);
  if (Number.isNaN(depMs)) return { ok: false, why: "no_airport" };
  const future = depMs > now.getTime();
  if (!future && now.getTime() - depMs > ARCHIVE_DAYS * 86_400_000) return { ok: false, why: "too_old" };

  const q = new URLSearchParams({ ids: icao, hours: "3" });
  if (!future) q.set("date", new Date(depMs).toISOString().replace(/\.\d{3}Z$/, "Z"));
  let rows: MetarRow[];
  try {
    const res = await fetchImpl(`${metarEndpoint()}${metarEndpoint().includes("?") ? "&" : "?"}${q}`);
    if (!res.ok) return { ok: false, why: "unavailable" };
    rows = (await res.json()) as MetarRow[];
    if (!Array.isArray(rows)) return { ok: false, why: "unavailable" };
  } catch {
    return { ok: false, why: "unavailable" };
  }
  const hit = pickReport(rows.filter((r) => r.icaoId === icao), future ? null : depMs);
  if (!hit) return { ok: false, why: "no_report" };
  return {
    ok: true,
    evidence: {
      icao,
      station: hit.name,
      raw: hit.rawOb,
      observedAt: new Date(hit.obsTime * 1000).toISOString(),
      visibility: readVisibility(hit.rawOb),
      basis: future ? "latest" : "at_departure",
      fetchedAt: now.toISOString(),
    },
  };
}
