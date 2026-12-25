// Pictures of the menus: node e2e/menus.mjs <folder> (dev server on 5183, node e2e/server.mjs running)
import { chromium } from "@playwright/test";
import { finish, rival } from "./play.ts";
const [out] = process.argv.slice(2);
const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu"] });
const sizes = { desktop: [1440, 900], tablet: [1024, 768], phone: [915, 412], tall: [412, 915] };
const info = { workerIndex: 9, testId: "pictures" };
for (const colorScheme of ["light", "dark"])
  for (const [name, [width, height]] of Object.entries(sizes)) {
    const phone = name === "phone" || name === "tall";
    const page = await (await browser.newContext({ viewport: { width, height }, colorScheme, hasTouch: name !== "desktop", isMobile: phone, deviceScaleFactor: phone ? 2 : 1 })).newPage();
    page.on("pageerror", (e) => console.log(name, "error:", e.message));
    page.on("console", (m) => { if (m.type() === "error") console.log(name, m.text().slice(0, 300)); });
    const shot = (part) => page.screenshot({ path: `${out}/${colorScheme}-${name}-${part}.png` });
    const press = (text) => page.getByRole("button", { name: text, exact: true }).click();
    const ready = () => page.waitForFunction(() => globalThis.raceAhead?.state === "ready", undefined, { timeout: 60000 });
    await page.goto("http://localhost:5183/?track=0&quality=1");
    await ready();
    const lap = await rival(page, info).catch((e) => console.log(e.message));
    await page.waitForTimeout(3000);
    await shot("1home");
    await press("Settings");
    await shot("2settings");
    await press("Back");
    if (name !== "tall") {
      await press("Time trial");
      await finish(page);
      await page.getByText("Checked by the server").waitFor().catch(() => console.log(name, "no news"));
      await shot("3trial");
      await press("Drive again");
      await page.waitForTimeout(3500);
      await shot("4ghost");
      await finish(page, 0.8);
      await page.waitForTimeout(500);
      await shot("5against");
      await press("Leaderboard");
    } else await press("Leaderboard");
    await page.waitForTimeout(800);
    await shot("6board");
    await press("Back");
    if (name !== "tall") {
      await press("Race now");
      await finish(page);
      await shot("7race");
    }
    if (lap) {
      await page.goto(`http://localhost:5183/c/${lap.id}?quality=1`);
      await ready();
      await page.waitForTimeout(700);
      await shot("8challenge");
    }
    await page.close();
  }
await browser.close();
