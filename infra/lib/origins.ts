// Which browser origins may call the backend's function URLs. No CDK imports, so a test can load it.

/** The local dev origins. */
export const DEV_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:5180", "http://127.0.0.1:5180"];

/** The hosted app's own origin. A plain `cdk deploy` keeps it. */
export const APP_ORIGINS = ["https://praapya.amplify.app"];

/** An allowed origin other than the dev ones: https, a host name, no path, no port and never a wildcard. */
const HTTPS_ORIGIN = /^https:\/\/[A-Za-z0-9.-]+$/;

/**
 * Dev origins, the hosted app's origin, PRAAPYA_SITE_ORIGIN when it is set (the same one value that web/site-origin.ts
 * puts in the page's canonical link and share image, so moving the site is one setting), and any extras in
 * PRAAPYA_APP_ORIGINS (comma-separated, optional), for example a preview address. It is read when the CDK runs. Every
 * origin that is not a dev origin must be https with no path, so a wildcard, an http address or a path throws and the
 * deploy stops.
 */
export function allowedOrigins(env: Record<string, string | undefined> = process.env): string[] {
  const extra = [env.PRAAPYA_SITE_ORIGIN?.trim().replace(/\/+$/, ""), ...(env.PRAAPYA_APP_ORIGINS ?? "").split(",")]
    .map((o) => o ?? "")
    .map((o) => o.trim())
    .filter(Boolean);
  for (const o of [...APP_ORIGINS, ...extra]) {
    if (!HTTPS_ORIGIN.test(o)) throw new Error(`allowed origin "${o}" is not an https origin without a path`);
  }
  return [...new Set([...DEV_ORIGINS, ...APP_ORIGINS, ...extra])];
}
