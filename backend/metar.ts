// GET ?ids=<ICAO>&hours=<1-6>&date=<ISO>: a narrow pass-through to aviationweather.gov's METAR service, for the hosted
// site (the dev server has its own, web/metar-proxy.ts, which this matches). The service sends no CORS header, so a page
// cannot call it. This accepts one airport from a CLOSED list (the airports in data/iata.json that have an ICAO code),
// an hour count and an optional date, checks each against a strict pattern, and sends only those to the service: no
// cookies, no headers from the browser, nothing about the passenger. It answers with four fields per report
// (station, name, raw report, time) and nothing else. Its role has no permissions beyond writing its own log group.
// Nothing here logs: not the query, not the answer, not an error.
//
// It is evidence only. Nothing in the rules engine, the result view, the card or the letters imports it or reads what it
// returns (tests/metar-lambda.test.ts), so a weather report can never change an entitlement or an amount.

import iata from "../data/iata.json";
import { json, methodOf, type FunctionUrlEvent, type FunctionUrlResult } from "./http";

const UPSTREAM = "https://aviationweather.gov/api/data/metar";
/** The service is asked to answer within this: well under the function's own timeout. */
export const UPSTREAM_TIMEOUT_MS = 4_000;
/** The service keeps 30 days of reports (the page refuses older flights; this refuses older dates too). */
const MAX_AGE_DAYS = 30;

/** The only airports this function will ask about: the ICAO codes in data/iata.json. */
export const AIRPORTS: ReadonlySet<string> = new Set(Object.values(iata.airports as Record<string, { icao?: string }>).flatMap((a) => (a.icao ? [a.icao] : [])));

/** The upstream URL for a request's query, or null when any part is not what is allowed. */
export function upstreamFor(query: Record<string, string | undefined>, now: Date = new Date()): string | null {
  const ids = query.ids;
  const hours = query.hours ?? "3";
  const date = query.date;
  if (!ids || !/^[A-Z]{4}$/.test(ids) || !AIRPORTS.has(ids)) return null;
  if (!/^[1-6]$/.test(hours)) return null;
  if (date !== undefined) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(date)) return null;
    const t = Date.parse(date);
    if (!Number.isFinite(t) || now.getTime() - t > MAX_AGE_DAYS * 86_400_000 || t - now.getTime() > 86_400_000) return null;
  }
  const q = new URLSearchParams({ ids, format: "json", hours });
  if (date) q.set("date", date);
  return `${UPSTREAM}?${q}`;
}

interface Row {
  icaoId: string;
  name: string;
  rawOb: string;
  obsTime: number;
}

/** Keeps the four fields the page reads, and only for the airport asked about. Anything else the service sent is dropped. */
export function slim(body: string, icao: string): Row[] {
  let rows: unknown;
  try {
    rows = JSON.parse(body);
  } catch {
    return [];
  }
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((r: Record<string, unknown>) =>
    r && r.icaoId === icao && typeof r.rawOb === "string" && typeof r.obsTime === "number" && r.rawOb.length <= 500
      ? [{ icaoId: icao, name: typeof r.name === "string" ? r.name.slice(0, 120) : "", rawOb: r.rawOb, obsTime: r.obsTime }]
      : [],
  );
}

/** The handler, with the clock and the network supplied so a test can use fakes. */
export function metarHandler(fetchImpl: typeof fetch = fetch, clock: () => Date = () => new Date()) {
  return async (event: FunctionUrlEvent): Promise<FunctionUrlResult> => {
    if (methodOf(event) !== "GET") return json(405, { error: "GET only" });
    const target = upstreamFor(event.queryStringParameters ?? {}, clock());
    if (!target) return json(400, { error: "bad request" });
    const icao = event.queryStringParameters!.ids!;
    try {
      const up = await fetchImpl(target, { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS), headers: { "user-agent": "raasta-weather-evidence" } });
      if (!up.ok) return json(502, { error: "the weather service did not return a report" });
      const out = json(200, slim(await up.text(), icao));
      out.headers["cache-control"] = "public, max-age=60";
      return out;
    } catch {
      return json(502, { error: "the weather service could not be reached" });
    }
  };
}

export const handler = metarHandler();
