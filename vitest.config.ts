import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // A test that renders a web component (tests/gmail-open.test.ts) imports react and react-dom: they live in web/node_modules.
  resolve: {
    alias: [
      { find: /^react$/, replacement: resolve("web/node_modules/react") },
      { find: /^react-dom\/server$/, replacement: resolve("web/node_modules/react-dom/server") },
    ],
  },
  test: {
    include: ["tests/**/*.test.ts", "checker/**/*.test.ts"],
    environment: "node",
    // tests/spa-routes.test.ts builds the web app, which needs web/node_modules. A plain `npm ci` at the root does not
    // install it, so a clean clone failed that suite. This installs it when it is missing (and does nothing otherwise).
    globalSetup: ["scripts/ensure-web-deps.mjs"],
  },
});
