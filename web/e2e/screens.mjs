// Pictures of the settings, track and reading screens: node e2e/screens.mjs <folder>
import { chromium } from "@playwright/test";
const out = process.argv[2];
if (!out) throw new Error("Name a folder for the pictures.");
const sizes = { desktop: [1440, 900], tablet: [1024, 768], phone: [915, 412], tall: [412, 915] };
const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
for (const colorScheme of ["light", "dark"]) {
  for (const [name, [width, height]] of Object.entries(sizes)) {
    const small = name === "phone" || name === "tall";
    const page = await (await browser.newContext({ viewport: { width, height }, colorScheme, isMobile: small, hasTouch: small })).newPage();
    const shot = (part) => page.waitForTimeout(400).then(() => page.screenshot({ path: `${out}/${colorScheme}-${name}-${part}.png` }));
    const press = (text) => page.getByRole("button", { name: text, exact: true }).click();
    await page.goto("http://localhost:5183/?track=0&quality=1");
    await page.waitForFunction(() => globalThis.raceAhead?.state === "ready", undefined, { timeout: 60000 });
    await shot("home");
    await press("Settings");
    await shot("settings");
    await page.locator(".menu").evaluate((m) => m.scrollTo(0, 9999));
    await shot("settings2");
    await press("Back");
    await press("Make a track");
    await page.getByRole("textbox").fill("snowy mountain hairpins at dusk");
    await press("Read it");
    await shot("make");
    await page.locator(".menu").evaluate((m) => m.scrollTo(0, 9999));
    await shot("make2");
    for (const at of ["results", "privacy"]) {
      await page.goto("http://localhost:5183/" + at);
      await page.locator("h1").waitFor();
      await shot(at);
      if (at === "results") (await page.locator(".page").evaluate((m) => m.scrollTo(0, 9999)), await shot("results2"));
    }
    await page.context().close();
  }
}
await browser.close();
