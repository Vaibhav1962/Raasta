// Direct links on a static host. The router draws every screen in the browser, so a host that only serves files
// needs a real file for each route. This builds the app, then checks that every route the router has (read from
// src/App.tsx) has a copy of the page in the build output, that the copies are the page, that a plain file
// server (no rewrite rules) serves them, and that everything they load is at an absolute path that exists.
// It also checks that deep links still work on the dev server.

import { createServer as createHttp, type Server } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, normalize, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, createServer as createVite, type ViteDevServer } from "vite";
import { replayDayIds, routeFolders, routePaths } from "../web/spa-routes";

// A route's copy differs from index.html in its canonical link and og:url only (web/site-origin.ts); everything else is the same.
const ownLinks = (html: string) => html.replace(/<link rel="canonical" href="[^"]*" \/>/, "").replace(/<meta property="og:url" content="[^"]*" \/>/, "");

const webRoot = resolve("web");
const appSource = readFileSync("web/src/App.tsx", "utf8");
const days = replayDayIds(readFileSync("data/replays.json", "utf8"));

// The routes, read a second way from the plugin's: every path="..." in the router that is not "/" or "*".
const routerPaths = [...appSource.matchAll(/\bpath="([^"]+)"/g)].map((m) => m[1]!).filter((p) => p !== "/" && p !== "*");
const concrete = routerPaths.flatMap((p) => (p.includes(":id") ? days.map((d) => p.replace(":id", d)) : [p]));

let out = "";
beforeAll(async () => {
  out = mkdtempSync(join(tmpdir(), "praapya-build-"));
  await build({ root: webRoot, configFile: join(webRoot, "vite.config.ts"), logLevel: "silent", build: { outDir: out, emptyOutDir: true } });
}, 180_000);
afterAll(() => rmSync(out, { recursive: true, force: true }));

describe("every route in the router has a copy of the page in the build", () => {
  it("has a 404.html that is the page, and the favicon and share image are in the build", () => {
    expect(readFileSync(join(out, "404.html")).equals(readFileSync(join(out, "index.html")))).toBe(true);
    for (const f of ["favicon.svg", "og.png"]) expect(existsSync(join(out, f)), f).toBe(true);
  });

  it("the router has the routes the app is known to have", () => {
    for (const p of ["/check", "/result", "/card", "/claim", "/reason", "/reply", "/follow-up", "/how", "/days", "/days/:id"]) expect(routerPaths, p).toContain(p);
    expect(days.length).toBeGreaterThanOrEqual(2);
  });

  it("the plugin's list of folders is the router's routes", () => {
    expect(routePaths(appSource).sort()).toEqual([...routerPaths].sort());
    expect(routeFolders(appSource, { id: days }).sort()).toEqual(concrete.map((p) => p.slice(1)).sort());
  });

  it("each route, and each replay day, has <route>/index.html identical to index.html except its own canonical link and og:url", () => {
    const index = readFileSync(join(out, "index.html"), "utf8");
    const own = ownLinks;
    for (const p of concrete) {
      const f = join(out, p, "index.html");
      expect(existsSync(f), p).toBe(true);
      expect(own(readFileSync(f, "utf8")) === own(index), p).toBe(true);
    }
  });
});

// A file server with no rewrite rules: a directory answers with its index.html, a missing file is a 404, as on a plain static host.
let http: Server;
let base = "";
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".woff": "font/woff", ".traineddata": "application/octet-stream", ".wasm": "application/wasm" };
beforeAll(async () => {
  http = createHttp((req, res) => {
    const path = normalize(decodeURIComponent((req.url ?? "/").split("?")[0]!)).replace(/^([/\\])+/, "");
    let file = join(out, path);
    if (!file.startsWith(out) || !existsSync(file)) return void res.writeHead(404).end("Not Found");
    if (statSync(file).isDirectory()) file = join(file, "index.html");
    if (!existsSync(file)) return void res.writeHead(404).end("Not Found");
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
  });
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(http.address() as { port: number }).port}`;
});
afterAll(() => void http.close());

describe("a plain file server serves a direct link, and the page's files load from there", () => {
  it("/<route>/ serves the app for every route, and a path with no copy is still Not Found", async () => {
    const index = readFileSync(join(out, "index.html"), "utf8");
    for (const p of concrete) {
      const res = await fetch(`${base}${p}/`);
      expect(res.status, p).toBe(200);
      expect(res.headers.get("content-type"), p).toMatch(/text\/html/);
      expect(ownLinks(await res.text()), p).toBe(ownLinks(index));
    }
    expect((await fetch(`${base}/nowhere/`)).status).toBe(404);
  });

  it("every script, style and font the page uses is an absolute path, so it is the same from any route", async () => {
    const html = readFileSync(join(out, "index.html"), "utf8");
    const refs = [...html.matchAll(/\b(?:src|href)="([^"]+)"/g)].map((m) => m[1]!).filter((r) => !r.startsWith("data:") && !/^https:\/\/[^/]+\/(?:og\.png)?$/.test(r)); // the canonical link and share image are absolute URLs on the site's own origin on purpose (web/site-origin.ts)
    expect(refs.length).toBeGreaterThanOrEqual(2);
    for (const r of refs) {
      expect(r, r).toMatch(/^\/(assets\/|favicon\.svg$)/); // absolute, whichever route the page is served from
      expect((await fetch(`${base}${r}`)).status, r).toBe(200);
    }
    // the stylesheet's fonts are absolute too, so they load from any route
    const cssRef = refs.find((r) => r.endsWith(".css"))!;
    const css = readFileSync(join(out, cssRef), "utf8");
    const fontUrls = [...css.matchAll(/url\(["']?([^)"']+\.woff2?)["']?\)/g)].map((m) => m[1]!);
    expect(fontUrls.length).toBeGreaterThan(5);
    for (const f of fontUrls) {
      expect(f, f).toMatch(/^\/assets\//);
      expect((await fetch(`${base}${f}`)).status, f).toBe(200);
    }
  });

  it("the Tesseract worker, its cores and the language data are at the paths the page asks for", async () => {
    const ocr = readFileSync("web/src/lib/ocr.ts", "utf8");
    expect(ocr).toContain("`${base}/tesseract/worker.min.js`");
    expect(ocr).toContain("`${base}/tesseract/core`");
    expect(ocr).toContain("`${base}/tessdata`");
    expect(readFileSync("web/vite.config.ts", "utf8")).not.toMatch(/\bbase:/); // the page is served from the root
    for (const f of [
      "tesseract/worker.min.js",
      "tesseract/core/tesseract-core-lstm.wasm.js",
      "tesseract/core/tesseract-core-simd-lstm.wasm.js",
      "tesseract/core/tesseract-core-relaxedsimd-lstm.wasm.js",
      "tessdata/eng.traineddata",
      "tessdata/hin.traineddata",
    ]) {
      const res = await fetch(`${base}/${f}`);
      expect(res.status, f).toBe(200);
      expect((await res.arrayBuffer()).byteLength, f).toBeGreaterThan(1000);
    }
  });
});

describe("deep links still work in dev", () => {
  let dev: ViteDevServer;
  let devBase = "";
  beforeAll(async () => {
    dev = await createVite({ root: webRoot, configFile: join(webRoot, "vite.config.ts"), logLevel: "silent", server: { port: 0, strictPort: false, host: "127.0.0.1" } });
    await dev.listen();
    devBase = `http://127.0.0.1:${(dev.httpServer!.address() as { port: number }).port}`;
  }, 60_000);
  afterAll(() => dev.close());

  it("every route answers with the app's page, and the build's route copies are not involved", async () => {
    for (const p of ["/", ...concrete]) {
      const res = await fetch(`${devBase}${p}`, { headers: { accept: "text/html" } });
      expect(res.status, p).toBe(200);
      const text = await res.text();
      expect(text, p).toContain('<div id="root">');
      expect(text, p).toContain("/src/main.tsx");
    }
    const plugin = readFileSync("web/spa-routes.ts", "utf8");
    expect(plugin).toMatch(/apply: "build"/);
  });
});
