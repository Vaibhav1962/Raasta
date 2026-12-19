// Installs web/'s and infra/'s dependencies when they are missing. The app lives in web/ with its own package.json and lockfile, and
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
// One marker file per folder that has its own package.json and lockfile. infra/ holds the CDK app; tests that read the
// synthesised template (and `cdk synth`) cannot run without aws-cdk-lib, esbuild and tsx from infra/node_modules.
const folders = [
  { dir: "web", marker: new URL("../web/node_modules/@vitejs/plugin-react/package.json", import.meta.url), why: "the app build and its tests" },
  { dir: "infra", marker: new URL("../infra/node_modules/aws-cdk-lib/package.json", import.meta.url), why: "the CDK template tests" },
];

function npmCi(dir) {
  // Run the npm that started this script (npm_execpath), so no shell or PATH lookup is involved; else fall back to `npm`.
  const npm = process.env.npm_execpath;
  return npm
    ? spawnSync(process.execPath, [npm, "ci", "--prefix", dir], { cwd: root, stdio: "inherit" })
    : spawnSync("npm", ["ci", "--prefix", dir], { cwd: root, stdio: "inherit", shell: process.platform === "win32" });
}

/** Runs `npm ci --prefix <dir>` for web/ and infra/ when their node_modules are missing. Throws if an install fails. */
export function ensureWebDeps() {
  for (const { dir, marker, why } of folders) {
    if (existsSync(marker)) continue;
    console.log(`${dir}/node_modules is missing; running \`npm ci --prefix ${dir}\` (${why} need it).`);
    if (npmCi(dir).status !== 0) throw new Error(`\`npm ci --prefix ${dir}\` failed. Run \`npm run setup\` from the repo root and read its error.`);
  }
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
