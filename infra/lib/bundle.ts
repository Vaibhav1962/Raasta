// Bundles one backend handler (and the rules engine or whatever else it imports) into a single file, at
// synth time, with esbuild. The AWS SDK is not bundled: the Node 24 Lambda runtime already has it.

import { mkdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const root = fileURLToPath(new URL("../../", import.meta.url));

/** The folder holding index.mjs for `backend/<file>`, ready for Code.fromAsset. */
export function bundleHandler(name: string, file: string): string {
  const outDir = fileURLToPath(new URL(`../build/${name}/`, import.meta.url));
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  buildSync({
    entryPoints: [`${root}backend/${file}`],
    outfile: `${outDir}index.mjs`,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
    minify: true,
    legalComments: "none",
    external: ["@aws-sdk/*"],
    mainFields: ["module", "main"],
    logLevel: "warning",
  });
  return outDir;
}
