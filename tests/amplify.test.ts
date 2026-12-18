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

  it("installs the repo root too, because web/ type-checks code that resolves packages from there", () => {
    expect(code).toMatch(/npm ci --prefix \.\./);
    expect(code).toMatch(/^\s*- npm ci\s*$/m);
  });

  it("uses Node 24, as the repo asks", () => {
    expect(code).toMatch(/nvm use 24/);
    expect(JSON.parse(readFileSync("package.json", "utf8")).engines.node).toBe(">=24");
  });

  it("holds no address, key or account detail, and does not name either API URL", () => {
    expect(yml).not.toMatch(/https?:\/\//);
    expect(yml).not.toMatch(/lambda-url|execute-api|amazonaws|\.amplifyapp\.com/);
    expect(yml).not.toMatch(/AKIA|ASIA|secret|password|token/i);
    expect(yml).not.toMatch(/\b\d{12}\b/);
    expect(code).not.toMatch(/VITE_[A-Z_]+=/);
  });
});
