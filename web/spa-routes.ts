// Direct links on a static host. The app is one page and the router in src/App.tsx draws every screen in the
// browser, so a host that only serves files answers /how with "Not Found": there is no such file. After the
// build, this copies dist/index.html to dist/<route>/index.html for every route the router has. The host then
// finds a file for a direct link, serves the app, and the client router takes over. It needs no host setting
// (no rewrite rule), so it works on any static host. Every asset path in the page is absolute (/assets/...,
// /tesseract/..., /tessdata/...), so the copies load them from the same place as the original.

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import { withCanonicalPath } from "./site-origin";

const here = fileURLToPath(new URL(".", import.meta.url));

/** The paths of the router's routes, read from the router's own source. "/" is the page itself and "*" is the fallback. */
export function routePaths(appSource: string): string[] {
  const paths = [...appSource.matchAll(/<Route\s+path="([^"]+)"/g)].map((m) => m[1]!);
  return paths.filter((p) => p !== "/" && p !== "*");
}

/** The ids a route's `:id` can take: the replay days. */
export function replayDayIds(replaysJson: string): string[] {
  const days = (JSON.parse(replaysJson) as { days?: { id?: unknown }[] }).days ?? [];
  return days.map((d) => d.id).filter((id): id is string => typeof id === "string" && /^[A-Za-z0-9._-]+$/.test(id));
}

/** Every folder that gets a copy of index.html, as "how", "days/delhi-fog-2025-12-31". A parameter is filled in for each value it can take. */
export function routeFolders(appSource: string, params: Record<string, string[]>): string[] {
  const out: string[] = [];
  for (const path of routePaths(appSource)) {
    let combos = [path.replace(/^\//, "")];
    for (const m of path.matchAll(/:(\w+)/g)) {
      const values = params[m[1]!] ?? [];
      combos = combos.flatMap((c) => values.map((v) => c.replace(`:${m[1]}`, v)));
    }
    out.push(...combos);
  }
  return [...new Set(out)];
}

/** Copies dist/index.html into each route's folder. Returns the folders it wrote. */
export function writeRouteCopies(outDir: string, appSource: string, params: Record<string, string[]>): string[] {
  const index = resolve(outDir, "index.html");
  if (!existsSync(index)) throw new Error(`no index.html in ${outDir}`);
  const folders = routeFolders(appSource, params);
  // Each copy is the page with its own canonical link and og:url (the home page's says "/"). The origin is the one already in the page.
  const page = readFileSync(index, "utf8");
  const origin = /<link rel="canonical" href="(https:\/\/[^"]+?)\/" \/>/.exec(page)?.[1];
  for (const f of folders) {
    mkdirSync(resolve(outDir, f), { recursive: true });
    if (origin) writeFileSync(resolve(outDir, f, "index.html"), withCanonicalPath(page, origin, f));
    else copyFileSync(index, resolve(outDir, f, "index.html"));
  }
  return folders;
}

/**
 * dist/404.html: the same page. A static host that serves a 404.html for an address with no file (many do) then
 * shows the app, and the router's own "not found" screen draws. The status the host sends is the host's own.
 */
export function write404Copy(outDir: string): void {
  const index = resolve(outDir, "index.html");
  if (!existsSync(index)) throw new Error(`no index.html in ${outDir}`);
  copyFileSync(index, resolve(outDir, "404.html"));
}

/** Build only: the dev and preview servers already answer every path with the app. */
export function spaRoutes(): Plugin {
  let outDir = resolve(here, "dist");
  return {
    name: "praapya-spa-routes",
    apply: "build",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle: {
      order: "post",
      handler() {
        const app = readFileSync(resolve(here, "src/App.tsx"), "utf8");
        const days = replayDayIds(readFileSync(resolve(here, "../data/replays.json"), "utf8"));
        writeRouteCopies(outDir, app, { id: days });
        write404Copy(outDir);
      },
    },
  };
}
