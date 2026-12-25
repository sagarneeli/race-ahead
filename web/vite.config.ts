import { defineConfig } from "vitest/config";

export default defineConfig({
  server: { port: 5183 },
  build: { target: "es2022", chunkSizeWarningLimit: 900 },
  test: { include: ["src/**/*.test.{ts,tsx}"] },
});
