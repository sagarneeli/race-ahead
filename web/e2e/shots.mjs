// Pictures of the race screen: node e2e/shots.mjs <folder> [screens|conditions]
import { chromium } from "@playwright/test";
import { autopilot } from "./autopilot.ts";
const [out, what = "screens"] = process.argv.slice(2);
const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu"] });
const start = (page) => page.getByRole("button", { name: "Start race" });
async function open(query, options) {
  const page = await (await browser.newContext(options)).newPage();
  page.on("pageerror", (e) => console.log("error:", e.message));
  page.on("console", (m) => { if (m.type() === "error") console.log(m.text().slice(0, 300)); });
  await page.goto("http://localhost:5183/?" + query);
  await start(page).and(page.locator(":enabled")).waitFor({ timeout: 40000 });
  await page.waitForTimeout(500);
  return page;
}
if (what === "screens") {
  const sizes = { desktop: [1440, 900], tablet: [1024, 768], phone: [915, 412] };
  for (const colorScheme of ["light", "dark"])
    for (const [name, [width, height]] of Object.entries(sizes)) {
      const phone = name === "phone";
      const page = await open("track=0", { viewport: { width, height }, colorScheme, hasTouch: name !== "desktop", isMobile: phone, deviceScaleFactor: phone ? 2 : 1 });
      const shot = (part) => page.screenshot({ path: `${out}/${colorScheme}-${name}-${part}.png` });
      await shot("1start");
      await start(page).click();
      await autopilot(page);
      await page.waitForTimeout(9000);
      await shot("2race");
      await page.getByRole("button", { name: "Pause" }).click({ force: true });
      await page.waitForTimeout(400);
      await shot("3pause");
      await page.close();
    }
} else {
  // Place, weather and time are the first six bits of a code.
  const letters = "0123456789abcdefghjkmnpqrstvwxyz";
  const first = await open("track=0&quality=3", {});
  const codes = await first.evaluate(async () => (await import("/src/engine/game.ts")).builtIn());
  await first.close();
  for (const [p, place] of ["coast", "forest", "mountain"].entries())
    for (const [w, weather] of ["clear", "rain", "fog", "snow"].entries())
      for (const [t, time] of ["day", "dusk", "night"].entries()) {
        const old = codes[p * 2 + 1];
        const low = letters.indexOf(old[1].toLowerCase()) & 15;
        const bits = (p << 8) | (w << 6) | (t << 4) | low;
        const page = await open("code=" + letters[bits >> 5] + letters[bits & 31] + old.slice(2), { viewport: { width: 960, height: 540 } });
        await start(page).click();
        await autopilot(page);
        await page.waitForTimeout(7000);
        await page.screenshot({ path: `${out}/${p}${place}-${w}${weather}-${t}${time}.png` });
        await page.close();
      }
}
await browser.close();
