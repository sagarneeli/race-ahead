import { defineConfig } from "@playwright/test";

const sizes = {
  desktop: { width: 1440, height: 900 },
  tablet: { width: 1024, height: 768 },
  phone: { width: 915, height: 412 },
};
// CI machines have no graphics chip. SOFTWARE=1 does the same here.
const software = !!process.env.SOFTWARE || process.platform !== "darwin";
const gpu = !software ? ["--use-angle=metal", "--enable-gpu"] : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"];

export default defineConfig({
  testDir: "e2e",
  timeout: software ? 300_000 : 90_000,
  expect: { timeout: software ? 40_000 : 15_000 },
  retries: process.env.CI ? 1 : 0,
  // Races share one graphics chip, so they take turns.
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: process.env.BASE_URL ?? "http://localhost:5190",
    trace: "retain-on-failure",
    // Its answers would bypass the slow and broken ones that tests make. offline.spec.ts allows it.
    serviceWorkers: "block",
    // Both themes: THEME=dark npx playwright test
    colorScheme: process.env.THEME === "dark" ? "dark" : "light",
    launchOptions: { args: [...gpu, "--ignore-gpu-blocklist"] },
  },
  // API_URL names a server that already runs, as in CI.
  webServer: [
    ...(process.env.API_URL ? [] : [{ command: "node e2e/server.mjs", url: "http://localhost:5191/healthz", timeout: 300_000, reuseExistingServer: !process.env.CI, gracefulShutdown: { signal: "SIGTERM" as const, timeout: 8000 } }]),
    ...(process.env.BASE_URL ? [] : [{ command: "npm run dev -- --port 5190 --strictPort", port: 5190, reuseExistingServer: !process.env.CI, env: { VITE_API_URL: "http://localhost:5191" } }]),
  ],
  projects: Object.entries(sizes).map(([name, viewport]) => ({ name, use: { viewport, hasTouch: name !== "desktop", isMobile: name === "phone" } })),
});
