import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The rules engine in ../rules has no AWS imports, so the app can run it directly
// until the /decide endpoint exists. Vite must be allowed to read the repo root.
export default defineConfig({
  plugins: [react()],
  server: {
    fs: { allow: [".."] },
    // File events do not reach a container through a Windows bind mount, so poll there.
    watch: process.env.CHOKIDAR_USEPOLLING === "true" ? { usePolling: true, interval: 300 } : undefined,
  },
  build: { target: "es2022" },
});
