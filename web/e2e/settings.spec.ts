import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { API, button, finish, open, state, visitor } from "./play";

test.beforeEach(({ page }, info) => visitor(page, info));
const flip = (page: Page, name: string) => page.locator(".menu, dialog").getByRole("checkbox", { name, exact: true }).last();
const settings = (page: Page) => button(page, "Settings").click();

test("tilt refused keeps touch and says so", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phones only");
  await page.addInitScript(() => void ((globalThis as any).DeviceMotionEvent = class { static requestPermission = async () => "denied"; }));
  await open(page);
  await flip(page, "Steer by tilting").click({ force: true });
  await expect(page.getByRole("status")).toContainText("Drag to steer");
  await expect(flip(page, "Steer by tilting")).not.toBeChecked();
  await button(page, "Race now").click();
  await expect.poll(() => state(page)).toBe("racing");
  await expect.poll(() => page.evaluate(() => (globalThis as any).raceAhead.run.clock)).toBeGreaterThan(300);
  const before = await page.evaluate(() => (globalThis as any).raceAhead.run.now[3]);
  await page.evaluate(() => {
    const on = document.getElementById("steer")!;
    on.setPointerCapture = () => {};
    const send = (type: string, clientX: number) => on.dispatchEvent(new PointerEvent(type, { pointerId: 7, clientX, clientY: 200, bubbles: true }));
    send("pointerdown", 200);
    send("pointermove", 270);
  });
  await expect.poll(() => page.evaluate(() => (globalThis as any).raceAhead.run.now[3])).not.toBeCloseTo(before, 1);
});

test("keys can be changed, and two actions cannot share one", async ({ page }) => {
  test.skip(await page.evaluate(() => matchMedia("(pointer: coarse)").matches), "keyboards only");
  await open(page);
  await settings(page);
  await page.getByRole("button", { name: /^Drift:/ }).click();
  await page.keyboard.press("KeyA");
  await expect(page.getByRole("status")).toContainText("A already steers left");
  await page.keyboard.press("KeyG");
  await expect(page.getByRole("button", { name: "Drift: G" })).toBeVisible();
  await page.getByRole("button", { name: /^Gas:/ }).click();
  await page.keyboard.press("KeyI");
  await page.reload();
  await expect.poll(() => state(page), { timeout: 40_000 }).toBe("ready");
  await button(page, "Time trial").click();
  await expect.poll(() => page.evaluate(() => (globalThis as any).raceAhead.run.clock)).toBeGreaterThan(100);
  const speed = () => page.evaluate(() => (globalThis as any).raceAhead.run.now[6] as number);
  await page.keyboard.down("KeyI");
  const from = await speed();
  await expect.poll(speed).toBeGreaterThan(from + 4);
  await page.keyboard.up("KeyI");
  await page.keyboard.press("Escape");
  await button(page, "Home").click();
  await settings(page);
  await button(page, "Use the usual keys").click();
  await expect(page.getByRole("button", { name: "Drift: Space" })).toBeVisible();
});

for (const name of ["Slower speed", "Steering help"]) {
  test(`slower speed and steering help mark a lap as unranked: ${name}`, async ({ page }) => {
    let sent = 0;
    page.on("request", (r) => void (r.method() === "POST" && r.url().startsWith(API) && sent++));
    await open(page);
    await settings(page);
    await flip(page, name).check({ force: true });
    await button(page, "Back").click();
    await button(page, "Time trial").click();
    await finish(page);
    await expect(page.locator("#news")).toContainText("not ranked");
    expect(sent).toBe(0);
    expect(await page.evaluate(() => localStorage.getItem("race-ahead-bests"))).toBeNull();
  });
}

test("the race runs at three quarters of its speed when slowed", async ({ page }) => {
  await open(page);
  await settings(page);
  await flip(page, "Slower speed").check({ force: true });
  await button(page, "Back").click();
  await button(page, "Time trial").click();
  const clock = () => page.evaluate(() => [(globalThis as any).raceAhead.run.clock as number, performance.now()]);
  await expect.poll(async () => (await clock())[0]).toBeGreaterThan(300);
  const a = await clock();
  await page.waitForTimeout(2500);
  const b = await clock();
  const rate = (b[0] - a[0]) / (b[1] - a[1]);
  expect(rate).toBeGreaterThan(0.6);
  expect(rate).toBeLessThan(0.8);
});

test("rivals can be set to a fixed level", async ({ page }) => {
  await open(page, "/?track=0&laps=1&quality=3");
  await settings(page);
  await page.getByRole("radio", { name: "Hard" }).check({ force: true });
  await button(page, "Back").click();
  await button(page, "Race now").click();
  await finish(page);
  expect(await page.evaluate(() => (globalThis as any).raceAhead.run.setup.rivals)).toBe(2);
  await expect(page.locator("#result")).toContainText("fixed level");
});

test("sound stays off until the first tap, and mute is remembered", async ({ page }) => {
  await page.addInitScript(() => {
    const Real = AudioContext;
    (globalThis as any).made = 0;
    (globalThis as any).AudioContext = class extends Real { constructor() { super(); (globalThis as any).made++; } };
  });
  await open(page);
  expect(await page.evaluate(() => (globalThis as any).made)).toBe(0);
  await settings(page);
  await flip(page, "Sound").uncheck({ force: true });
  await page.reload();
  await expect.poll(() => state(page), { timeout: 40_000 }).toBe("ready");
  await button(page, "Race now").click();
  await expect.poll(() => state(page)).toBe("racing");
  expect(await page.evaluate(() => (globalThis as any).raceAhead.sound().out.gain.value)).toBe(0);
});

test("the results page matches results/rivals.json", async ({ page }) => {
  const { rows } = JSON.parse(readFileSync("../results/rivals.json", "utf8"));
  await page.goto("/results");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("rivals");
  const shown = await page.getByRole("table").getByRole("row").evaluateAll((all) => all.slice(1).map((r) => [...r.children].map((c) => c.textContent)));
  expect(shown).toEqual(rows.map((r: any) => [r.player, r.rivals, r.medianGapSeconds.toFixed(2), r.p90GapSeconds.toFixed(2), String(r.underThreeSeconds), String(r.medianPlace), r.averageLeadChanges.toFixed(2)]).map(([p, k, ...n]: string[]) => [p[0].toUpperCase() + p.slice(1), k === "medium" ? "Fixed, medium" : "Adaptive", ...n]));
});
