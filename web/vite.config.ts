import { metarProxy } from "./metar-proxy";
import { pollyDev } from "./polly-dev";
import { spaRoutes } from "./spa-routes";
import { siteOrigin, siteOriginPlugin } from "./site-origin";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

const here = fileURLToPath(new URL(".", import.meta.url));

/**
 * The screenshot reader (Tesseract.js) needs its worker script and its WebAssembly core. By default it
 * fetches them from a CDN; Praapya serves them itself. They are read from node_modules, so nothing
 * generated is committed: the dev server answers /tesseract/* and the build emits the same files.
 * Only the "lstm" builds are needed (the language data is LSTM-only); the loader picks by CPU features.
 */
const OCR_FILES: Record<string, string> = {
  "tesseract/worker.min.js": "node_modules/tesseract.js/dist/worker.min.js",
  "tesseract/core/tesseract-core-lstm.wasm.js": "node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js",
  "tesseract/core/tesseract-core-simd-lstm.wasm.js": "node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js",
  "tesseract/core/tesseract-core-relaxedsimd-lstm.wasm.js": "node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js",
};

function ocrAssets(): Plugin {
  return {
    name: "praapya-ocr-assets",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = OCR_FILES[(req.url ?? "").split("?")[0]!.replace(/^\//, "")];
        if (!file) return next();
        res.setHeader("Content-Type", "text/javascript");
        res.end(readFileSync(resolve(here, file)));
      });
    },
    generateBundle() {
      for (const [fileName, src] of Object.entries(OCR_FILES)) {
        this.emitFile({ type: "asset", fileName, source: readFileSync(resolve(here, src)) });
      }
    },
  };
}

// The rules engine in ../rules has no AWS imports, so the app can run it directly
// until the /decide endpoint exists. Vite must be allowed to read the repo root.
export default defineConfig(({ command, mode }) => ({
  // Development only. PRAAPYA_DEV_GMAIL_TO=<your inbox> in web/.env.local (not VITE_: Vite copies every VITE_ variable into
  // the browser bundle, and this one must never be there) replaces the To address of "Open in Gmail" with
  // that inbox, so the button can be tried without a real airline address in the window. It is defined here, and only
  // for the dev server (command "serve"): a production build always gets "", so the address is not in the build
  // whatever the environment holds (tests/gmail-open.test.ts builds with it set and looks).
  define: { __DEV_GMAIL_TO__: JSON.stringify(command === "serve" ? (loadEnv(mode, here, "PRAAPYA_DEV_").PRAAPYA_DEV_GMAIL_TO ?? "") : "") },
  plugins: [react(), ocrAssets(), metarProxy(), pollyDev(), siteOriginPlugin(siteOrigin({ ...loadEnv(mode, here, "PRAAPYA_SITE_"), ...(process.env.PRAAPYA_SITE_ORIGIN ? { PRAAPYA_SITE_ORIGIN: process.env.PRAAPYA_SITE_ORIGIN } : {}) })), spaRoutes()],
  server: {
    // Listen on IPv4 loopback explicitly. Left alone, Vite on Windows can bind only to ::1, and then
    // http://127.0.0.1:5173 is refused. Both http://localhost:5173 and http://127.0.0.1:5173 work with
    // this. (Docker overrides the host on its command line.) If 5173 is busy, Vite moves to the next port.
    host: "127.0.0.1",
    port: 5173,
    fs: { allow: [".."] },
    // File events do not reach a container through a Windows bind mount, so poll there.
    watch: process.env.CHOKIDAR_USEPOLLING === "true" ? { usePolling: true, interval: 300 } : undefined,
  },
  build: { target: "es2022" },
}));
