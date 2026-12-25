// Checks and pictures nitro on each track: node e2e/nitro.mjs <folder> [WxH] [touch]
import { chromium } from "@playwright/test";
import { autopilot } from "./autopilot.ts";
const [out, size = "1280x720", touch] = process.argv.slice(2);
const [width, height] = size.split("x").map(Number);
const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu"] });
let failed = 0;
for (const track of [0, 1, 2]) {
  const page = await (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: touch ? 2 : 1, hasTouch: !!touch, isMobile: !!touch })).newPage();
  const seen = new Set();
  page.on("console", (m) => { const t = m.text().slice(0, 700); if (["error", "warning"].includes(m.type()) && !seen.has(t)) { seen.add(t); failed++; if (seen.size < 4) console.log(m.type(), t); } });
  page.on("pageerror", (e) => { failed++; console.log("error:", e.message); });
  await page.goto("http://localhost:5183/?track=" + track);
  await page.getByRole("button", { name: "Start race" }).waitFor({ timeout: 40000 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}/n${track}-start.png` });
  await page.getByRole("button", { name: "Start race" }).click();
  await autopilot(page);
  await page.waitForTimeout(5200);
  const state = () => page.evaluate(() => { const n = globalThis.raceAhead.run.now; return { speed: n[6], tank: n[10], burning: n[11] }; });
  const before = await state();
  // Watches the whole press: near a corner, nitro rightly stops as soon as the car must slow.
  await page.evaluate(() => { globalThis.burned = 0; setInterval(() => (globalThis.burned += globalThis.raceAhead.run.now[11]), 16); });
  if (touch) await page.evaluate(() => document.getElementById("nitro").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 9 })));
  else await page.keyboard.down("Shift");
  await page.waitForTimeout(700);
  const during = { ...(await state()), burned: await page.evaluate(() => globalThis.burned) };
  await page.screenshot({ path: `${out}/n${track}-boost.png` });
  if (touch) await page.evaluate(() => document.getElementById("nitro").dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 9 })));
  else await page.keyboard.up("Shift");
  await page.waitForTimeout(4500);
  await page.screenshot({ path: `${out}/n${track}-race.png` });
  const ok = during.burned > 3 && during.tank < before.tank;
  if (!ok) failed++;
  console.log(ok ? "ok  " : "FAIL", "nitro on track", track, JSON.stringify({ before, during }));
  console.log(await page.evaluate(() => { const { scene, frames, quality } = globalThis.raceAhead; const { calls, triangles } = scene.renderer.info.render; return JSON.stringify({ ...frames.report(quality.level), calls, triangles }); }));
  await page.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
