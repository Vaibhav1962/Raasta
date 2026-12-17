import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The rules engine in ../rules has no AWS imports, so the app can run it directly
// until the /decide endpoint exists. Vite must be allowed to read the repo root.
export default defineConfig({
  plugins: [react()],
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
});
