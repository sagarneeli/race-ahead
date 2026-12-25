// Pictures of the start screen and a driven race: node e2e/shoot-rough.mjs <folder> [query] [WxH]
import { chromium } from "@playwright/test";
const [out, query = "", size = "1280x640", touch] = process.argv.slice(2);
const [width, height] = size.split("x").map(Number);
const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu"] });
const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: touch ? 2 : 1, hasTouch: !!touch, isMobile: !!touch });
const page = await context.newPage();
page.on("console", (m) => ["error", "warning"].includes(m.type()) && console.log(m.type(), m.text().slice(0, 900)));
page.on("pageerror", (e) => console.log("error:", e.message));
const begin = Date.now();
await page.goto("http://localhost:5183/?" + query);
await page.getByRole("button", { name: "Start race" }).waitFor({ timeout: 40000 });
console.log("ready after", Date.now() - begin, "ms");
await page.waitForTimeout(700);
await page.screenshot({ path: `${out}/start.png` });
await page.getByRole("button", { name: "Start race" }).click();
const { autopilot } = await import("./autopilot.ts");
await autopilot(page);
for (const [i, wait] of [1500, 5000, 9000, 11000].entries()) {
  await page.waitForTimeout(wait);
  await page.screenshot({ path: `${out}/race${i}.png` });
}
console.log(await page.evaluate(() => { const { scene, frames, quality } = globalThis.roughRace; const { calls, triangles } = scene.renderer.info.render; return JSON.stringify({ ...frames.report(quality.level), calls, triangles }); }));
await browser.close();
