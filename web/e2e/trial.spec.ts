import { expect, type Page, test } from "@playwright/test";
import { API, button, finish, open, rival, state, visitor } from "./play";

test.beforeEach(({ page }, info) => visitor(page, info));
const news = (page: Page) => page.locator("#news");
const trial = async (page: Page) => {
  await open(page);
  await button(page, "Time trial").click();
  await finish(page);
};

test("a finished lap shows the server's time and rank", async ({ page }) => {
  await trial(page);
  await expect(news(page)).toContainText(/Checked by the server: \d:\d\d\.\d\d, place \d+/);
  const [local, server] = await Promise.all([page.locator("#result h2").textContent(), news(page).textContent()]);
  expect(server).toContain(local!.match(/\d:\d\d\.\d\d/)![0]);
  await expect(page.locator("#result").getByText("Sector 3")).toBeVisible();
});

test("an offline lap waits, is sent once, and shows one result", async ({ page, context }) => {
  let sent = 0;
  page.on("requestfinished", (r) => void (r.method() === "POST" && r.url().endsWith("/v1/laps") && sent++));
  await open(page);
  await context.setOffline(true);
  await button(page, "Time trial").click();
  await finish(page);
  await expect(news(page)).toContainText("kept on this device");
  await context.setOffline(false);
  await expect(news(page)).toContainText("Checked by the server", { timeout: 20_000 });
  await page.evaluate(() => { for (let i = 0; i < 3; i++) dispatchEvent(new Event("online")); });
  await page.waitForTimeout(800);
  expect(sent).toBe(1);
  await expect(news(page)).toHaveCount(1);
  expect(await page.evaluate(() => localStorage.getItem("race-ahead-queue"))).toBe("[]");
});

test("each refusal has a plain message", async ({ page }) => {
  const messages = {
    malformed: "could not read", too_long: "five minutes", old_version: "earlier version", not_finished: "did not reach the finish",
    closed: "has closed", name: "another name", too_many: "sent again", busy: "sent again", unavailable: "sent again",
  };
  let reason = "";
  await page.route(API + "/v1/laps", (route) => route.fulfill({ status: ["busy", "unavailable"].includes(reason) ? 503 : reason === "too_many" ? 429 : 422, headers: { "retry-after": "60", "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-expose-headers": "retry-after" }, json: { reason } }));
  await open(page);
  for (const [why, text] of Object.entries(messages)) {
    reason = why;
    await button(page, why === "malformed" ? "Time trial" : "Drive again").click();
    await finish(page);
    await expect(news(page), why).toContainText(text);
    await expect(news(page), why).not.toContainText(why.includes("_") ? why : "undefined");
  }
});

test("a ghost drives the same lap", async ({ page }) => {
  await trial(page);
  const first = await page.evaluate(() => (globalThis as any).raceAhead.run.clock);
  await button(page, "Drive again").click();
  // This time slower, so that the ghost finishes before the player.
  await finish(page, 0.6);
  const [mine, ghost] = await page.evaluate(() => { const { run } = (globalThis as any).raceAhead; return [run.clock, run.ghost.clock]; });
  expect(ghost).toBe(first);
  expect(mine).toBeGreaterThan(first);
  await expect(page.locator("#result")).toContainText("+");
});

test("a challenge link opens the same track and ghost", async ({ page }, info) => {
  await open(page, "/?track=0&quality=3");
  const lap = await rival(page, info, 1);
  await page.goto(`/c/${lap.id}?quality=3`);
  await expect(page.getByRole("heading", { name: "Pine Switchbacks" })).toBeVisible({ timeout: 40_000 });
  await button(page, "Race this ghost").click();
  await finish(page);
  const [code, ghost] = await page.evaluate(() => { const { run } = (globalThis as any).raceAhead; return [run.setup.code, run.setup.ghost.ms]; });
  expect([code, ghost]).toEqual([lap.code, lap.ms]);
});

test("a link from an older version explains itself", async ({ page }, info) => {
  await open(page);
  const lap = await rival(page, info);
  const old = Buffer.from(lap.lap);
  old.writeUInt16LE(0, 2);
  await page.route(API + "/v1/laps/*", (route) => route.fulfill({ body: old, headers: { "access-control-allow-origin": "*" } }));
  await page.goto(`/c/${lap.id}?quality=3`);
  await expect(page.getByRole("status")).toContainText("earlier version of the game");
  await page.unroute(API + "/v1/laps/*");
  await page.goto("/c/00000000-0000-4000-8000-000000000000?quality=3");
  await expect(page.getByRole("status")).toContainText("no longer here");
  await expect(button(page, "Go to the start")).toBeVisible();
});

test("a lap can be started over at once", async ({ page }) => {
  await open(page);
  await button(page, "Time trial").click();
  await expect.poll(() => state(page)).toBe("racing");
  await expect.poll(() => page.evaluate(() => (globalThis as any).raceAhead.run.clock)).toBeGreaterThan(400);
  await page.keyboard.press("t");
  expect(await page.evaluate(() => (globalThis as any).raceAhead.run.clock)).toBeLessThan(400);
});
