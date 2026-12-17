import { defineConfig } from "vitest/config";

// Separate from the normal suite: this one reads real messages and writes the log.
export default defineConfig({
  test: { include: ["fieldtest/*.run.ts"], environment: "node" },
});
