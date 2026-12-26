// Store pictures from real play, against the running containers: node e2e/store.mjs
// The computer that takes them needs a graphics card.
import { mkdirSync } from "node:fs";
import { chromium } from "@playwright/test";
const site = process.env.BASE_URL ?? "http://localhost:3000";
const DEVICES = {
  "play/phone": [960, 540, 2],
  "play/tablet": [1280, 800, 2],
  "appstore/iphone-6.9": [956, 440, 3],
  "appstore/ipad-13": [1376, 1032, 2],
};
const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
for (const [device, [width, height, deviceScaleFactor]] of Object.entries(DEVICES)) {
  const folder = new URL("../../store/" + device, import.meta.url).pathname;
  mkdirSync(folder, { recursive: true });
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const shot = (name) => page.screenshot({ path: folder + "/" + name + ".jpg", type: "jpeg", quality: 90 });
  const press = (name) => page.getByRole("button", { name, exact: true }).click();
  const ready = () => page.waitForFunction(() => globalThis.raceAhead?.state === "ready", undefined, { timeout: 60_000 });
  const race = async (track, name, seconds) => {
    await page.goto(site + "/?laps=1&track=" + track);
    await ready();
    await press("Race now");
    await page.waitForFunction((s) => globalThis.raceAhead.state === "racing" && globalThis.raceAhead.run.clock > s * 1000, seconds, { timeout: 90_000 });
    await page.locator("#nitro").dispatchEvent("pointerdown", { pointerId: 9 });
    await page.waitForTimeout(700);
    await shot(name);
  };
  await page.goto(site + "/?track=0");
  await ready();
  // The car then steers itself, and only the nitro is pressed.
  await press("Settings");
  await page.getByRole("checkbox", { name: "Steering help" }).check({ force: true });
  await press("Back");
  await page.waitForTimeout(800);
  await shot("4-menu");
  await press("Make a track");
  await page.getByRole("textbox").fill("snowy mountain hairpins at dusk");
  await press("Read it");
  await page.waitForTimeout(1500);
  await shot("5-make");
  await race(0, "1-coast", 9);
  await race(1, "2-rain", 12);
  await race(2, "3-night", 10);
  await context.close();
}
{
  const page = await browser.newPage({ viewport: { width: 1024, height: 500 } });
  await page.goto(site + "/?laps=1&track=1");
  await page.waitForFunction(() => globalThis.raceAhead?.state === "ready", undefined, { timeout: 60_000 });
  await page.evaluate(() => localStorage.clear());
  await page.getByRole("button", { name: "Race now", exact: true }).click();
  await page.waitForFunction(() => globalThis.raceAhead.state === "racing" && globalThis.raceAhead.run.clock > 6000, undefined, { timeout: 90_000 });
  await page.evaluate(() => {
    // Only the road and the name.
    document.querySelector("#view").parentElement.parentElement.querySelectorAll(":scope > :not(:first-child)").forEach((e) => (e.style.display = "none"));
    const name = Object.assign(document.createElement("div"), { innerHTML: "Race <span style='color:#ff6b42'>Ahead</span>" });
    name.style.cssText = "position:fixed;left:56px;top:48px;font:850 104px/0.9 'Saira Variable';font-stretch:75%;color:#fff;text-shadow:0 2px 24px rgb(0 0 0/.6)";
    document.body.append(name);
  });
  await page.waitForTimeout(200);
  await page.screenshot({ path: new URL("../../store/play/feature.jpg", import.meta.url).pathname, type: "jpeg", quality: 92 });
}
await browser.close();
