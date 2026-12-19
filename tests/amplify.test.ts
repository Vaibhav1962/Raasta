// amplify.yml: a monorepo build for web/, with no addresses, keys or account details in it.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const yml = readFileSync("amplify.yml", "utf8");
const code = yml.replace(/^\s*#.*$/gm, "");

describe("amplify.yml", () => {
  it("builds web/ as the app root, from the dist folder, with the build the repo already has", () => {
    expect(code).toMatch(/^applications:/m);
    expect(code).toMatch(/appRoot:\s*web\s*$/m);
    expect(code).toMatch(/baseDirectory:\s*dist\s*$/m);
    expect(code).toMatch(/npm run build/);
    expect(JSON.parse(readFileSync("web/package.json", "utf8")).scripts.build).toBe("tsc --noEmit && vite build");
  });

  it("installs inside web/ only: the production build does not lean on the repo root's node_modules", () => {
    expect(code).toMatch(/^\s*- npm ci\s*$/m);
    expect(code).not.toMatch(/--prefix|cd \.\./);
    const tsconfig = readFileSync("web/tsconfig.json", "utf8");
    const include = JSON.parse(tsconfig).include as string[];
    // Only the browser code and the shared pure modules. The dev-server files and the Node/AWS-backed audio
    // module are checked by tsconfig.node.json instead, so a web-only install can build.
    expect(include.sort()).toEqual(["../checker", "../rules", "src"]);
    expect(JSON.parse(tsconfig).compilerOptions.types).toEqual(["vite/client"]);
    const node = readFileSync("web/tsconfig.node.json", "utf8");
    for (const f of ["vite.config.ts", "metar-proxy.ts", "polly-dev.ts", "../audio"]) expect(node).toContain(f);
    const pkg = JSON.parse(readFileSync("web/package.json", "utf8"));
    expect(pkg.devDependencies["@types/node"]).toBeTruthy();
    expect(pkg.scripts.typecheck).toBe("tsc --noEmit");
    expect(pkg.scripts["typecheck:dev"]).toBe("tsc --noEmit -p tsconfig.node.json");
  });

  it("uses Node 24, as the repo asks", () => {
    expect(code).toMatch(/nvm use 24/);
    expect(JSON.parse(readFileSync("package.json", "utf8")).engines.node).toBe(">=22.12.0");
  });

  it("holds no address, key or account detail, and does not name either API URL", () => {
    expect(yml).not.toMatch(/https?:\/\//);
    expect(yml).not.toMatch(/lambda-url|execute-api|amazonaws|\.amplifyapp\.com/);
    expect(yml).not.toMatch(/AKIA|ASIA|secret|password|token/i);
    expect(yml).not.toMatch(/\b\d{12}\b/);
    expect(code).not.toMatch(/VITE_[A-Z_]+=/);
  });
});
