import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts", "checker/**/*.test.ts"],
    environment: "node",
    // tests/spa-routes.test.ts builds the web app, which needs web/node_modules. A plain `npm ci` at the root does not
    // install it, so a clean clone failed that suite. This installs it when it is missing (and does nothing otherwise).
    globalSetup: ["scripts/ensure-web-deps.mjs"],
  },
});
