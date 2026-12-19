// The hosted site's own address, in one place. It is used to make the Open Graph image and the canonical link
// absolute (a link preview cannot load "/og.png": it has no site to resolve it against) and, when the backend is
// deployed, as an origin the backend's CORS list allows (infra/lib/origins.ts reads the same variable).
//
// PRAAPYA_SITE_ORIGIN is the one setting. Not VITE_-prefixed on purpose: nothing in the browser code reads it; it is
// written into the page's <head> at build time and nowhere else. It is an address, not a secret. Unset, the default
// below is used. A value that is not an https origin without a path stops the build.

import type { Plugin } from "vite";

/** The address the hosted app is served at. tests/site-origin.test.ts holds it equal to the backend's default CORS origin. */
export const DEFAULT_SITE_ORIGIN = "https://praapya.amplify.app";

const HTTPS_ORIGIN = /^https:\/\/[A-Za-z0-9.-]+$/;
export const SITE_ORIGIN_TOKEN = "%PRAAPYA_SITE_ORIGIN%";

/** The site origin from the environment: a trailing slash is dropped; anything that is not an https origin throws. */
export function siteOrigin(env: Record<string, string | undefined> = process.env): string {
  const raw = (env.PRAAPYA_SITE_ORIGIN ?? "").trim().replace(/\/+$/, "");
  if (!raw) return DEFAULT_SITE_ORIGIN;
  if (!HTTPS_ORIGIN.test(raw)) throw new Error(`PRAAPYA_SITE_ORIGIN "${raw}" is not an https origin without a path or port`);
  return raw;
}

/** Fills the origin into every placeholder in the page. */
export function withSiteOrigin(html: string, origin: string): string {
  return html.split(SITE_ORIGIN_TOKEN).join(origin);
}

/** The canonical link and og:url for one route of the build: "/" for the home page, "/how" for the how page. */
export function withCanonicalPath(html: string, origin: string, folder: string): string {
  const url = folder ? `${origin}/${folder.replace(/^\/+|\/+$/g, "")}/` : `${origin}/`;
  return html.replace(`<link rel="canonical" href="${origin}/" />`, `<link rel="canonical" href="${url}" />`).replace(`<meta property="og:url" content="${origin}/" />`, `<meta property="og:url" content="${url}" />`);
}

export function siteOriginPlugin(origin: string): Plugin {
  return { name: "praapya-site-origin", transformIndexHtml: { order: "pre", handler: (html) => withSiteOrigin(html, origin) } };
}
