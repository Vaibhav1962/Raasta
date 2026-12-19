// A narrow pass-through to aviationweather.gov's METAR service. The service sends no CORS header, so a
// page cannot call it directly. This accepts an airport code, an optional date and an hour count, checks
// each against a strict pattern, and sends only those to the service: no cookies, no headers from the
// browser, nothing about the passenger. In production the same path would be a small function behind the
// same URL; until then it runs wherever the Vite server runs (dev, preview and the Docker container).

import type { Plugin } from "vite";

const UPSTREAM = "https://aviationweather.gov/api/data/metar";

/** The upstream URL for a request's query string, or null when any part is not what is allowed. */
export function upstreamFor(search: string): string | null {
  const p = new URLSearchParams(search);
  const ids = p.get("ids");
  const hours = p.get("hours") ?? "3";
  const date = p.get("date");
  if (!ids || !/^[A-Z]{4}$/.test(ids)) return null;
  if (!/^[1-6]$/.test(hours)) return null;
  if (date !== null && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(date)) return null;
  const q = new URLSearchParams({ ids, format: "json", hours });
  if (date) q.set("date", date);
  return `${UPSTREAM}?${q}`;
}

type Next = () => void;
type Req = { url?: string; method?: string };
type Res = { statusCode: number; setHeader(k: string, v: string): void; end(body?: string): void };

export async function handleMetar(req: Req, res: Res, next: Next, fetchImpl: typeof fetch = fetch): Promise<void> {
  const url = req.url ?? "";
  if (!url.startsWith("/api/metar")) return next();
  const fail = (code: number, msg: string) => {
    res.statusCode = code;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ error: msg }));
  };
  if (req.method !== "GET") return fail(405, "GET only");
  const target = upstreamFor(url.includes("?") ? url.slice(url.indexOf("?") + 1) : "");
  if (!target) return fail(400, "bad request");
  try {
    const up = await fetchImpl(target, { signal: AbortSignal.timeout(10_000), headers: { "User-Agent": "praapya-weather-evidence" } });
    const body = await up.text();
    if (!up.ok) return fail(502, "the weather service did not return a report");
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "max-age=60");
    res.end(body || "[]");
  } catch {
    fail(502, "the weather service could not be reached");
  }
}

export function metarProxy(): Plugin {
  // The hook must return nothing: a returned value is run by Vite as a post-hook.
  const use = (server: { middlewares: { use(fn: (req: Req, res: Res, next: Next) => void): unknown } }): void => {
    server.middlewares.use((req, res, next) => void handleMetar(req, res, next));
  };
  return { name: "praapya-metar-proxy", configureServer: use, configurePreviewServer: use };
}
