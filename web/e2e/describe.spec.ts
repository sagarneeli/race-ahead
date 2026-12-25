import { expect, type Page, test } from "@playwright/test";
import { API, button, finish, open, state, visitor } from "./play";

test.beforeEach(({ page }, info) => visitor(page, info));
const pick = (page: Page, group: string, name: string) => page.getByRole("group", { name: group }).getByRole("radio", { name, exact: true });
const mood = (page: Page) => page.evaluate(async () => (await import(/* @vite-ignore */ "/src/scene/mood.ts" as string)).readCode((globalThis as any).raceAhead.run.setup.code));
async function describe(page: Page, text: string) {
  await button(page, "Make a track").click();
  await page.getByRole("textbox", { name: "Describe your track" }).fill(text);
  await button(page, "Read it").click();
}

test("a description becomes settings that can be changed before racing", async ({ page }) => {
  let asked = 0;
  await page.route(API + "/v1/tracks/describe", (route) => (asked++, route.continue()));
  await open(page);
  await describe(page, "rainy mountain hairpins at night");
  await expect(page.getByRole("status")).toContainText("without AI");
  for (const [group, name] of [["Scenery", "Mountain"], ["Weather", "Rain"], ["Time", "Night"]]) await expect(pick(page, group, name)).toBeChecked();
  expect(asked, "common words need no server").toBe(0);
  await pick(page, "Weather", "Snow").check({ force: true });
  await button(page, "Use this track").click();
  await expect(page.getByRole("radio", { name: /^Your track/ })).toBeChecked();
  await expect.poll(() => state(page), { timeout: 40_000 }).toBe("ready");
  expect(await mood(page)).toEqual({ place: "mountain", weather: "snow", time: "night" });
  await button(page, "Race now").click();
  await finish(page);
  await button(page, "Home").click();
  await page.goto("/?quality=3");
  await expect(page.getByRole("radio", { name: /^Your track/ })).toBeChecked();
});

test("it says when AI read the description", async ({ page }) => {
  await page.route(API + "/v1/tracks/describe", (route) => route.fulfill({
    headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" },
    json: { source: "ai", left_over: ["spooky"], settings: { scenery: "forest", weather: "fog", time: "night", length: 0, hills: 1, corners: 4, width: 0 } },
  }));
  await open(page);
  await describe(page, "somewhere spooky");
  await expect(page.getByRole("status")).toContainText("AI chose these settings");
  await expect(pick(page, "Weather", "Fog")).toBeChecked();
  await expect(pick(page, "Corners", "5 of 5")).toBeChecked();
});

test("works offline with common words", async ({ page, context }) => {
  await open(page);
  await context.setOffline(true);
  await describe(page, "a foggy forest for zebras");
  await expect(pick(page, "Weather", "Fog")).toBeChecked();
  await expect(pick(page, "Scenery", "Forest")).toBeChecked();
  await expect(page.getByRole("status")).toContainText("zebras");
  await button(page, "Use this track").click();
  await expect(page.getByRole("radio", { name: /^Your track/ })).toBeChecked();
});
