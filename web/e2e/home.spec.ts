import { expect, test } from "@playwright/test";
import { API, button, open, state, visitor } from "./play";

test.beforeEach(({ page }, info) => visitor(page, info));
/** The car on show before a race has a clock too. */
const clock = () => (globalThis as any).raceAhead.state === "racing" && ((globalThis as any).raceAhead.run.clock as number);

test("Race now starts within one tap and is drivable within 3 seconds @speed", async ({ page }) => {
  await open(page, "/?quality=2");
  const tapped = Date.now();
  await button(page, "Race now").click();
  await page.waitForFunction(clock, undefined, { polling: 50 });
  expect(Date.now() - tapped).toBeLessThan(Number(process.env.START_WITHIN_MS ?? 3000));
});

test("a tap before the 3D scene is ready still counts", async ({ page }) => {
  await page.route("**/car*.glb", async (route) => (await new Promise((r) => setTimeout(r, 2000)), route.continue()));
  await page.goto("/?quality=3");
  await button(page, "Race now").click();
  expect(await state(page)).toBe("loading");
  await page.waitForFunction(clock, undefined, { timeout: 40_000 });
});

test("the still picture shows before the 3D scene", async ({ page }) => {
  await page.route("**/car*.glb", async (route) => (await new Promise((r) => setTimeout(r, 2500)), route.continue()));
  await page.goto("/?quality=3");
  const still = page.locator("img.still");
  await expect.poll(() => still.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(600);
  expect(await state(page)).toBe("loading");
  await expect.poll(() => state(page), { timeout: 40_000 }).toBe("ready");
  await expect(still).toHaveCSS("opacity", "0");
});

test("a track and a car can be chosen, and the choice is kept", async ({ page }) => {
  await open(page, "/?quality=3");
  await expect(page.getByRole("radio", { name: /^Today/ })).toBeChecked();
  await page.getByRole("radio", { name: /^Summit Pass/ }).check({ force: true });
  await page.getByRole("radio", { name: "Heavy" }).check({ force: true });
  await expect.poll(() => state(page), { timeout: 40_000 }).toBe("ready");
  await button(page, "Race now").click();
  await expect.poll(() => page.evaluate(() => { const { setup } = (globalThis as any).raceAhead.run; return [setup.car, setup.laps]; })).toEqual([1, 3]);
  await page.reload();
  await expect(page.getByRole("radio", { name: "Heavy" })).toBeChecked();
});

test("a car can be changed while a track is still loading", async ({ page }) => {
  await open(page, "/?quality=3");
  await page.route("**/car*.glb", async (route) => (await new Promise((r) => setTimeout(r, 1500)), route.continue()));
  await page.getByRole("radio", { name: /^Summit Pass/ }).check({ force: true });
  await expect.poll(() => state(page)).toBe("loading");
  await page.getByRole("radio", { name: "Heavy" }).check({ force: true });
  await expect.poll(() => state(page), { timeout: 40_000 }).not.toBe("loading");
  expect(await state(page)).toBe("ready");
});

test("the sky is the right way up", async ({ page }) => {
  await open(page, "/?quality=3");
  const [shown, file] = await page.evaluate(async () => {
    const { image } = (globalThis as any).raceAhead.scene.assets.view;
    const top = (picture: ImageBitmap) => {
      const g = new OffscreenCanvas(64, 1).getContext("2d")!;
      g.drawImage(picture, 0, 0, picture.width, 16, 0, 0, 64, 1);
      return Array.from(g.getImageData(0, 0, 64, 1).data);
    };
    const names = performance.getEntriesByType("resource").map((r) => r.name).filter((n) => /view-[-\w]+\.webp/.test(n));
    return [top(image), top(await createImageBitmap(await (await fetch(names.at(-1)!)).blob()))];
  });
  const off = shown.reduce((sum, v, i) => sum + Math.abs(v - file[i]), 0) / shown.length;
  expect(off).toBeLessThan(3);
});

test("a sleeping server never blocks a race", async ({ page }) => {
  await page.route(API + "/v1/**", () => {});
  await open(page);
  await button(page, "Leaderboard").click();
  await expect(page.getByRole("status")).toContainText("waking up", { timeout: 8000 });
  await button(page, "Back").click();
  await button(page, "Race now").click();
  await page.waitForFunction(clock);
});

test("a track link opens that track, and a broken one says so", async ({ page }) => {
  await open(page, "/?track=1&quality=3");
  const code = await page.evaluate(() => (globalThis as any).raceAhead.run.setup.code as string);
  const other = code.slice(0, -1) + (code.endsWith("0") ? "1" : "0");
  await open(page, `/t/${other}?quality=3`);
  expect(await page.evaluate(() => (globalThis as any).raceAhead.run.setup.code)).toBe(other);
  await expect(page.getByRole("radio", { name: /^Shared track/ })).toBeChecked();
  await open(page, "/t/nonsense?quality=3");
  await expect(page.getByRole("status")).toContainText("not a track");
});

test("today's track changes at midnight in a game that stays open", async ({ page }) => {
  const code = () => page.evaluate(() => (globalThis as any).raceAhead.run.setup.code as string);
  await page.clock.setFixedTime("2027-01-10T23:59:00Z");
  await open(page, "/?quality=3");
  const was = await code();
  await page.clock.setFixedTime("2027-01-11T00:01:00Z");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect.poll(async () => (await state(page)) === "ready" && (await code()) !== was, { timeout: 40_000 }).toBe(true);
  await expect(page.getByRole("radio", { name: /^Today/ })).toBeChecked();
});
