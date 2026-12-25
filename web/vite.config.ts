import { defineConfig } from "vitest/config";

export default defineConfig({
  // The results page reads ../results.
  server: { port: 5183, fs: { allow: [".."] } },
  build: { target: "es2022", chunkSizeWarningLimit: 900 },
  test: { include: ["src/**/*.test.{ts,tsx}"] },
});
