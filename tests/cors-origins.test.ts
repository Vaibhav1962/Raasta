// Which origins the deployed function URLs allow: dev, the hosted app by default, extras only if asked,
// and never a wildcard, an http address or a path.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { allowedOrigins, APP_ORIGINS, DEV_ORIGINS } from "../infra/lib/origins";

describe("allowed origins", () => {
  it("a plain deploy (no PRAAPYA_APP_ORIGINS) allows the dev origins and https://praapya.amplify.app, and nothing else", () => {
    expect(allowedOrigins({})).toEqual([...DEV_ORIGINS, "https://praapya.amplify.app"]);
    expect(APP_ORIGINS).toEqual(["https://praapya.amplify.app"]);
    expect(allowedOrigins({ PRAAPYA_APP_ORIGINS: "" })).toEqual(allowedOrigins({}));
  });

  it("PRAAPYA_APP_ORIGINS is an optional extra, added after the defaults and never duplicated", () => {
    expect(allowedOrigins({ PRAAPYA_APP_ORIGINS: "https://preview.example.com, https://praapya.amplify.app" })).toEqual([
      ...DEV_ORIGINS,
      "https://praapya.amplify.app",
      "https://preview.example.com",
    ]);
  });

  it("refuses wildcards, http, paths, ports and empty hosts in the extras", () => {
    for (const bad of ["*", "https://*.amplify.app", "http://example.com", "https://example.com/app", "https://example.com:8443", "https://", "example.com", "null"]) {
      expect(() => allowedOrigins({ PRAAPYA_APP_ORIGINS: bad }), bad).toThrow(/not an https origin/);
    }
  });

  it("the defaults themselves hold no wildcard and no http address except the localhost dev ones", () => {
    const all = allowedOrigins({});
    expect(all.some((o) => o.includes("*"))).toBe(false);
    for (const o of all) expect(o.startsWith("https://") || /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(o), o).toBe(true);
  });

  it("every function URL in the backend takes its CORS list from allowedOrigins()", () => {
    const url = readFileSync("infra/lib/function-url.ts", "utf8");
    expect(url).toMatch(/allowOrigins:\s*allowedOrigins\(\)/);
    expect(url).not.toMatch(/allowOrigins:\s*\[/);
    const corsLine = url.split("\n").find((l) => l.includes("cors:")) ?? "";
    expect(corsLine).toContain("allowedOrigins()");
    expect(corsLine).not.toContain("*"); // (principal: "*" elsewhere is the public-URL invoke permission, not CORS)
    const stack = readFileSync("infra/lib/backend-stack.ts", "utf8");
    expect((stack.match(/addPublicUrl\(/g) ?? []).length).toBeGreaterThanOrEqual(4);
  });
});
