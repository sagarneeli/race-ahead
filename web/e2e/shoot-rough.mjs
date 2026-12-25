import { chromium } from "@playwright/test";
const out = process.argv[2];
const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 640 } });
page.on("console", (m) => m.type() === "error" && console.log("console:", m.text()));
page.on("pageerror", (e) => console.log("error:", e.message));
await page.goto("http://localhost:5183/");
await page.getByRole("button", { name: "Start with touch" }).click();
await page.waitForFunction(() => globalThis.roughRace);
const { autopilot } = await import("./autopilot.ts");
await autopilot(page);
for (const [i, wait] of [2500, 6000, 9000, 12000].entries()) {
  await page.waitForTimeout(wait);
  await page.screenshot({ path: `${out}/rough${i}.png` });
}
console.log(await page.evaluate(() => { const { run, scene, frames, quality } = globalThis.roughRace; return JSON.stringify({ hud: document.getElementById("hud").textContent, ...frames.report(quality.level), calls: scene.renderer.info.render, gpu: scene.renderer.getContext().getParameter(scene.renderer.getContext().RENDERER) }); }));
await browser.close();
