// The hosted site's address (PRAAPYA_SITE_ORIGIN, one value): an absolute share image and canonical link in the
// build, the same address allowed by the backend's CORS list, and a weather block that says so on the hosted build.

import { execSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { afterAll, describe, expect, it, vi } from "vitest";
import { build } from "vite";
import { allowedOrigins, APP_ORIGINS } from "../infra/lib/origins";
import { DEFAULT_SITE_ORIGIN, siteOrigin, withCanonicalPath, withSiteOrigin } from "../web/site-origin";
import { weatherLookupAvailable } from "../web/src/lib/weather";
import { WeatherEvidence } from "../web/src/ui/Evidence";
import { LangProvider } from "../web/src/state/lang";
import { en } from "../web/src/strings/en";
import { hi } from "../web/src/strings/hi";

describe("the one site-origin value", () => {
  it("defaults to https://praapya.amplify.app, the origin the backend's CORS list allows by default", () => {
    expect(DEFAULT_SITE_ORIGIN).toBe("https://praapya.amplify.app");
    expect(siteOrigin({})).toBe(DEFAULT_SITE_ORIGIN);
    expect(APP_ORIGINS).toEqual([DEFAULT_SITE_ORIGIN]);
    expect(allowedOrigins({})).toContain(DEFAULT_SITE_ORIGIN);
  });
  it("PRAAPYA_SITE_ORIGIN replaces it in the page and is added to the CORS list: one setting moves both", () => {
    expect(siteOrigin({ PRAAPYA_SITE_ORIGIN: "https://praapya.example.org/" })).toBe("https://praapya.example.org");
    expect(allowedOrigins({ PRAAPYA_SITE_ORIGIN: "https://praapya.example.org/" })).toContain("https://praapya.example.org");
  });
  it("refuses a value that is not an https origin without a path, in the build and in the backend", () => {
    for (const bad of ["http://praapya.example.org", "https://praapya.example.org/app", "https://*.example.org", "praapya.example.org", "https://x.org:8443"]) {
      expect(() => siteOrigin({ PRAAPYA_SITE_ORIGIN: bad }), bad).toThrow(/not an https origin/);
      expect(() => allowedOrigins({ PRAAPYA_SITE_ORIGIN: bad }), bad).toThrow(/not an https origin/);
    }
  });
  it("fills the placeholder and gives each route its own canonical link", () => {
    const page = `<link rel="canonical" href="%PRAAPYA_SITE_ORIGIN%/" />\n<meta property="og:url" content="%PRAAPYA_SITE_ORIGIN%/" />\n<meta property="og:image" content="%PRAAPYA_SITE_ORIGIN%/og.png" />`;
    const filled = withSiteOrigin(page, "https://a.example.org");
    expect(filled).not.toContain("%");
    expect(filled).toContain('content="https://a.example.org/og.png"');
    const how = withCanonicalPath(filled, "https://a.example.org", "how");
    expect(how).toContain('<link rel="canonical" href="https://a.example.org/how/" />');
    expect(how).toContain('<meta property="og:url" content="https://a.example.org/how/" />');
    expect(withCanonicalPath(filled, "https://a.example.org", "")).toBe(filled);
  });
});

describe("the build", () => {
  const dirs: string[] = [];
  afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
  async function built(env: string | undefined) {
    const out = mkdtempSync(join(tmpdir(), "praapya-site-"));
    dirs.push(out);
    const before = process.env.PRAAPYA_SITE_ORIGIN;
    if (env === undefined) delete process.env.PRAAPYA_SITE_ORIGIN;
    else process.env.PRAAPYA_SITE_ORIGIN = env;
    try {
      await build({ root: resolve("web"), configFile: resolve("web/vite.config.ts"), logLevel: "silent", build: { outDir: out, emptyOutDir: true } });
    } finally {
      if (before === undefined) delete process.env.PRAAPYA_SITE_ORIGIN;
      else process.env.PRAAPYA_SITE_ORIGIN = before;
    }
    return out;
  }
  const tag = (html: string, re: RegExp) => re.exec(html)?.[1];

  it("by default the share image, twitter image and canonical link are absolute URLs on https://praapya.amplify.app", async () => {
    const out = await built(undefined);
    const html = readFileSync(join(out, "index.html"), "utf8");
    expect(html).not.toContain("%PRAAPYA_SITE_ORIGIN%");
    expect(tag(html, /property="og:image" content="([^"]+)"/)).toBe("https://praapya.amplify.app/og.png");
    expect(tag(html, /name="twitter:image" content="([^"]+)"/)).toBe("https://praapya.amplify.app/og.png");
    expect(tag(html, /rel="canonical" href="([^"]+)"/)).toBe("https://praapya.amplify.app/");
    expect(tag(readFileSync(join(out, "how/index.html"), "utf8"), /rel="canonical" href="([^"]+)"/)).toBe("https://praapya.amplify.app/how/");
    expect(tag(readFileSync(join(out, "how/index.html"), "utf8"), /property="og:url" content="([^"]+)"/)).toBe("https://praapya.amplify.app/how/");
    expect(tag(readFileSync(join(out, "404.html"), "utf8"), /rel="canonical" href="([^"]+)"/)).toBe("https://praapya.amplify.app/");
  }, 180_000);

  it("with PRAAPYA_SITE_ORIGIN set, only that address is in the page's links, and the address is not in the scripts", async () => {
    const out = await built("https://praapya.example.org");
    const html = readFileSync(join(out, "index.html"), "utf8");
    expect(tag(html, /property="og:image" content="([^"]+)"/)).toBe("https://praapya.example.org/og.png");
    expect(tag(html, /rel="canonical" href="([^"]+)"/)).toBe("https://praapya.example.org/");
    expect(html).not.toContain("praapya.amplify.app");
  }, 180_000);
});

describe("the weather block on the hosted build", () => {
  // LangProvider reads the saved language from localStorage, so a stand-in holds the one this render needs.
  const render = (lang: "en" | "hi", available: boolean) => {
    vi.stubGlobal("localStorage", { getItem: () => lang, setItem: () => undefined });
    try {
      return renderToStaticMarkup(createElement(LangProvider, null, createElement(WeatherEvidence, { icao: "VIDP", dep: "2026-12-20T06:00", available })));
    } finally {
      vi.unstubAllGlobals();
    }
  };

  it("the lookup exists only in development: a production build (DEV false) has none", () => {
    expect(weatherLookupAvailable({ DEV: true })).toBe(true);
    expect(weatherLookupAvailable({ DEV: false })).toBe(false);
    expect(weatherLookupAvailable({})).toBe(false);
  });
  it("where there is none, the block says so in both languages, and never shows a failure or a loading line", () => {
    for (const [lang, s] of [["en", en], ["hi", hi]] as const) {
      const html = render(lang, false);
      expect(html).toContain(s.evidence.weather.hosted);
      expect(html).not.toContain(s.evidence.weather.unavailable.slice(0, 12));
      expect(html).not.toContain(s.evidence.weather.loading);
    }
    expect(en.evidence.weather.hosted).toMatch(/not available in the hosted version/i);
  });
  it("does not call /api/metar when there is no lookup", () => {
    const src = readFileSync("web/src/ui/Evidence.tsx", "utf8");
    expect(src.indexOf("if (!available) return;")).toBeGreaterThan(-1);
    expect(src.indexOf("if (!available) return;")).toBeLessThan(src.indexOf("fetchWeather({ icao, dep })"));
  });
  it("the privacy screen lists the weather lookup only where it exists", () => {
    const src = readFileSync("web/src/screens/Privacy.tsx", "utf8");
    expect(src).toMatch(/weatherLookupAvailable\(\) \? <li key="weather">/);
    expect(JSON.stringify(en.privacy.sections)).not.toContain("NOAA");
    expect(en.privacy.weatherLookup).toContain("NOAA");
  });
});

describe("no addresses, keys or account IDs in the repository", () => {
  it("no tracked file holds a function URL, an API address, an access key or the AWS account's ID", () => {
    const files = execSync("git ls-files", { encoding: "utf8" }).split("\n").filter(Boolean).filter((f) => !/\.(png|woff2?|traineddata|wasm|gz|ico|pdf)$/.test(f) && !f.endsWith("package-lock.json"));
    const bad = /lambda-url\.[a-z0-9-]+\.on\.aws|execute-api\.[a-z0-9-]+\.amazonaws\.com|AKIA[0-9A-Z]{16}|aws_secret_[a]ccess_key|arn:aws:[a-z0-9-]+:[a-z0-9-]*:(?!(\d)\1{11}:)\d{12}:/i;
    const hits = files.filter((f) => bad.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });
});
