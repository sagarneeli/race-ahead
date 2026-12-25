// Drives a whole race and prints the frame report: node e2e/full.mjs <file> [query]
import { chromium } from "@playwright/test";
const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu"] });
const page = await (await browser.newContext({ viewport: { width: 915, height: 412 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })).newPage();
page.on("console", (m) => ["error", "warning"].includes(m.type()) && console.log(m.type(), m.text().slice(0, 300)));
page.on("pageerror", (e) => console.log("error:", e.message));
await page.goto("http://localhost:5183/?" + (process.argv[3] ?? ""));
await page.getByRole("button", { name: "Start race" }).click({ timeout: 40000 });
const { autopilot } = await import("./autopilot.ts");
await autopilot(page);
await page.getByRole("button", { name: "Race again" }).waitFor({ timeout: 300000 });
await page.screenshot({ path: process.argv[2] });
console.log(await page.evaluate(() => { const { scene, frames, quality } = globalThis.raceAhead; const { calls, triangles } = scene.renderer.info.render; return JSON.stringify({ ...frames.report(quality.level), calls, triangles }); }));
await page.getByRole("button", { name: "Race again" }).click();
await page.getByRole("button", { name: "Start race" }).waitFor({ timeout: 40000 });
await browser.close();
