import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { autopilot } from "./autopilot";

const ready = (page: Page) => page.getByRole("button", { name: "Race now" });
async function race(page: Page, query = "track=0&laps=1&quality=2") {
  await page.goto("/?" + query);
  await ready(page).click({ timeout: 40_000 });
  await expect(page.locator("#hud")).toBeVisible();
}
/** Past the engine's own countdown, with the clock running. */
const underWay = async (page: Page) => {
  await expect.poll(() => page.evaluate(() => (globalThis as any).raceAhead.state), { timeout: 40_000 }).toBe("racing");
  await expect.poll(() => clock(page), { timeout: 40_000 }).toBeGreaterThan(500);
};
const clock = (page: Page) => page.evaluate(() => (globalThis as any).raceAhead.run.clock as number);
const paused = (page: Page) => page.getByRole("dialog", { name: "Paused" });
const hide = (page: Page, hidden: boolean) =>
  page.evaluate((hidden) => {
    Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);

test.beforeEach(({ page }) => {
  page.on("pageerror", (e) => expect.soft(e.message, "no errors on the page").toBe(""));
});

test("a race can be finished with the keyboard", async ({ page }) => {
  test.setTimeout(400_000);
  await race(page);
  await autopilot(page);
  await expect(page.getByRole("heading", { name: /^You (won|finished)/ })).toBeVisible({ timeout: 300_000 });
  await page.getByRole("button", { name: "Race again" }).click();
  await underWay(page);
  expect(await clock(page)).toBeLessThan(5000);
});

test("leaving the page pauses, and coming back counts down from the same moment", async ({ page }) => {
  await race(page);
  await underWay(page);
  await hide(page, true);
  await expect(paused(page)).toBeVisible();
  const at = await clock(page);
  await expect.poll(() => page.evaluate(() => (globalThis as any).raceAhead.sound().ctx.state)).toBe("suspended");
  await hide(page, false);
  await page.waitForTimeout(1200);
  expect(await clock(page), "nothing moves until the driver is ready").toBe(at);
  const resume = page.getByRole("button", { name: "Resume" });
  await expect(resume).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(paused(page)).toBeHidden();
  await expect(page.locator("#count")).toHaveText("3");
  await expect(page.locator("#count")).toHaveText("1");
  expect(await clock(page)).toBe(at);
  await expect(page.locator("#count")).toBeHidden();
  await expect.poll(() => clock(page)).toBeGreaterThan(at);
  expect(await clock(page)).toBeLessThan(at + 2000);
});

test("nothing on the road covers anything else on small phones", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "Thumb buttons are for touch.");
  // A full-screen window cannot change its size.
  await page.addInitScript(() => (Element.prototype.requestFullscreen = () => Promise.reject(new Error("not here"))));
  await race(page);
  await expect(page.locator("#pads")).toBeVisible();
  for (const [width, height] of [[915, 412], [862, 359], [667, 375], [640, 320]]) {
    await page.setViewportSize({ width, height });
    const overlaps = await page.evaluate(() => {
      const parts = ["#hud .standing", "#hud .times", "#map", "#hud .corner", ".gauge", "#reset", "#drift", "#nitro", "#brake"];
      const boxes = parts.map((p) => [p, document.querySelector(p)!.getBoundingClientRect()] as const);
      return boxes.flatMap(([a, p], i) => boxes.slice(i + 1).filter(([, q]) => p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom).map(([b]) => a + " and " + b));
    });
    expect(overlaps, `${width} by ${height}`).toEqual([]);
  }
});

test("the race can be paused and started again by hand", async ({ page }) => {
  await race(page);
  await underWay(page);
  await page.keyboard.press("Escape");
  await expect(paused(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(paused(page)).toBeHidden();
  // Leaving during the countdown pauses again.
  await hide(page, true);
  await expect(paused(page)).toBeVisible();
  await hide(page, false);
  await page.waitForTimeout(3500);
  await expect(paused(page)).toBeVisible();
  await page.getByRole("button", { name: "Start again" }).click();
  await expect(paused(page)).toBeHidden();
  await underWay(page);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Home" }).click();
  await expect(ready(page)).toBeEnabled();
});

test("a lost 3D view returns or offers a restart", async ({ page }) => {
  await race(page);
  await underWay(page);
  const lose = () => page.evaluate(() => void (globalThis as any).raceAhead.scene.renderer.getContext().getExtension("WEBGL_lose_context").loseContext());
  await lose();
  await expect(page.locator("#count")).toHaveText("3", { timeout: 30_000 });
  const at = await clock(page);
  expect(at).toBeGreaterThan(500);
  await expect.poll(() => clock(page), { timeout: 40_000 }).toBeGreaterThan(at);

  await page.evaluate(() => {
    const canvas = HTMLCanvasElement.prototype as any;
    canvas.kept = canvas.getContext;
    canvas.getContext = function (kind: string, ...rest: unknown[]) {
      return kind.startsWith("webgl") ? null : canvas.kept.call(this, kind, ...rest);
    };
  });
  await lose();
  const again = page.getByRole("button", { name: "Restart the view" });
  await expect(again).toBeVisible({ timeout: 30_000 });
  const stopped = await clock(page);
  await page.evaluate(() => void ((HTMLCanvasElement.prototype as any).getContext = (HTMLCanvasElement.prototype as any).kept));
  await again.click();
  await expect(page.locator("#count")).toHaveText("3", { timeout: 30_000 });
  expect(await clock(page)).toBe(stopped);
});

test("a browser without 3D is told so", async ({ page }) => {
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext as any;
    (HTMLCanvasElement.prototype as any).getContext = function (kind: string, ...rest: unknown[]) {
      return kind.startsWith("webgl") ? null : real.call(this, kind, ...rest);
    };
  });
  await page.goto("/?track=0");
  await expect(page.getByRole("status")).toContainText("cannot show 3D");
});

test("holding a phone upright pauses, and a brief turn does not", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phones only");
  // A full-screen window cannot be given another size.
  await page.addInitScript(() => void ((Element.prototype as any).requestFullscreen = undefined));
  const [wide, tall] = [{ width: 915, height: 412 }, { width: 412, height: 915 }];
  await race(page);
  await underWay(page);
  await page.setViewportSize(tall);
  await page.waitForTimeout(400);
  await page.setViewportSize(wide);
  await page.waitForTimeout(1400);
  const hint = page.getByText("Turn your phone sideways");
  await expect(hint).toBeHidden();
  const moving = await clock(page);
  await expect.poll(() => clock(page)).toBeGreaterThan(moving);
  await page.setViewportSize(tall);
  await expect(hint).toBeVisible({ timeout: 4000 });
  const at = await clock(page);
  await page.setViewportSize(wide);
  await expect(page.locator("#count")).toBeVisible();
  expect(await clock(page)).toBe(at);
  await expect.poll(() => clock(page), { timeout: 40_000 }).toBeGreaterThan(at);
});

for (const reducedMotion of ["reduce", "no-preference"] as const) {
  test(`reduced motion removes shake, blur and horizon tilt: ${reducedMotion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await race(page, "track=0&laps=1&quality=0");
    await page.evaluate(() => {
      const { scene } = (globalThis as any).raceAhead;
      const most = ((globalThis as any).most = { shake: 0, blur: 0, tilt: 0 });
      const draw = scene.draw.bind(scene);
      scene.draw = (...a: unknown[]) => {
        draw(...a);
        for (const k of Object.keys(most) as (keyof typeof most)[]) most[k] = Math.max(most[k], Math.abs(scene.motion[k]));
      };
    });
    await autopilot(page);
    // By the race's own clock, which is slower than a real one without a graphics chip.
    await expect.poll(() => clock(page), { timeout: 120_000 }).toBeGreaterThan(13_000);
    const { most, film } = await page.evaluate(() => ({ most: (globalThis as any).most, film: (globalThis as any).raceAhead.scene.filmOn }));
    // Blur belongs to an effect that is off without a graphics chip.
    if (!film) delete most.blur;
    if (reducedMotion === "reduce") expect(Math.max(...(Object.values(most) as number[]))).toBe(0);
    else for (const v of Object.values(most)) expect(v).toBeGreaterThan(0.001);
  });
}

for (const scene of ["#ffffff", "#000000"]) {
  test(`controls and numbers pass axe over the brightest and darkest scenes: ${scene}`, async ({ page }) => {
    // The road itself cannot be measured, so its brightest and darkest pictures stand in.
    // The dial and the nitro ring run beside the numbers, but axe cannot see that. It also
    // takes the big number's empty line height for text outside its plate.
    const check = async (what: string) => {
      const found = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      expect(found.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target + " " + n.any[0]?.message).join("; ")}`), what).toEqual([]);
      const unsure = found.incomplete.filter((v) => v.id === "color-contrast").flatMap((v) => v.nodes);
      expect(unsure.map((n) => `${n.target} ${n.any[0]?.message}`), what).toEqual([]);
    };
    await page.goto("/?track=0&laps=1&quality=2");
    await expect(ready(page)).toBeEnabled({ timeout: 40_000 });
    await page.addStyleTag({ content: `#view { visibility: hidden } html, body, #root { background: ${scene} !important } .gauge svg, #pads #nitro::before { visibility: hidden } #place { font-size: 36px !important }` });
    await check("start");
    await ready(page).click();
    await underWay(page);
    await check("race");
    await page.keyboard.press("Escape");
    await expect(paused(page)).toBeVisible();
    await check("pause");
  });
}
