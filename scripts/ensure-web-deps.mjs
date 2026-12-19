// Installs web/'s dependencies when they are missing. The app lives in web/ with its own package.json and lockfile, and
// a plain `npm ci` at the root does not install them. tests/spa-routes.test.ts and the design audit build the app, and
// web/vite.config.ts imports @vitejs/plugin-react from web/node_modules; without that folder the build cannot even read
// its config. Does nothing when the folder is there.
//
// Used by vitest.config.ts (globalSetup, so every way of running the tests gets it: npm test, npx vitest, watch mode,
// Docker) and by scripts/design-audit.mjs. Run it by hand: node scripts/ensure-web-deps.mjs

import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const marker = new URL("../web/node_modules/@vitejs/plugin-react/package.json", import.meta.url);

/** Runs `npm ci --prefix web` when web/node_modules is missing. Throws if the install fails. */
export function ensureWebDeps() {
  if (existsSync(marker)) return;
  console.log("web/node_modules is missing; running `npm ci --prefix web` (the app build and its tests need it).");
  // Run the npm that started this script (npm_execpath), so no shell or PATH lookup is involved; else fall back to `npm`.
  const npm = process.env.npm_execpath;
  const r = npm
    ? spawnSync(process.execPath, [npm, "ci", "--prefix", "web"], { cwd: root, stdio: "inherit" })
    : spawnSync("npm", ["ci", "--prefix", "web"], { cwd: root, stdio: "inherit", shell: process.platform === "win32" });
  if (r.status !== 0) throw new Error("`npm ci --prefix web` failed. Run `npm run setup` from the repo root and read its error.");
}

/** Vitest's globalSetup entry. */
export default function setup() {
  ensureWebDeps();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    ensureWebDeps();
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
