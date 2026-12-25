import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { button, finish, open, rival, visitor } from "./play";

test.beforeEach(({ page }, info) => visitor(page, info));

test("the board marks your lap, and its laps can be raced", async ({ page }, info) => {
  await open(page);
  const other = await rival(page, info);
  await button(page, "Time trial").click();
  await finish(page);
  await expect(page.locator("#news")).toContainText("Checked by the server");
  await button(page, "Leaderboard").click();
  const mine = page.getByRole("listitem").filter({ hasText: "You" });
  await expect(mine).toHaveCount(1);
  await expect(page.getByText("not who drove it")).toBeVisible();
  await page.locator(`[data-lap="${other.id}"]`).getByRole("button", { name: /^Race the ghost of Swift Heron 42/ }).click();
  await finish(page);
  expect(await page.evaluate(() => (globalThis as any).raceAhead.run.setup.ghost.ms)).toBe(other.ms);
});

test("Delete my laps empties the board of them and resets the key", async ({ page }) => {
  await open(page);
  await button(page, "Time trial").click();
  await finish(page);
  await expect(page.locator("#news")).toContainText("Checked by the server");
  const key = () => page.evaluate(() => JSON.parse(localStorage.getItem("race-ahead-player")!).key as string);
  const was = await key();
  await button(page, "Leaderboard").click();
  const mine = page.getByRole("listitem").filter({ hasText: "You" });
  await expect(mine).toHaveCount(1);
  await button(page, "Delete my laps").click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete my laps" }).click();
  await expect(page.getByRole("status")).toContainText("deleted");
  await expect(mine).toHaveCount(0);
  expect(await key()).not.toBe(was);
  expect(await page.evaluate(() => localStorage.getItem("race-ahead-bests"))).toBe("{}");
});

test("home, board and result pass axe", async ({ page }, info) => {
  const check = async (what: string) => {
    const found = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(found.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target + " " + n.any[0]?.message).join("; ")}`), what).toEqual([]);
  };
  await open(page);
  await rival(page, info);
  await check("home");
  await button(page, "Leaderboard").click();
  await expect(page.getByRole("listitem").first()).toBeVisible();
  await check("board");
  await button(page, "Back").click();
  await button(page, "Controls").click();
  await check("controls");
  await button(page, "Back").click();
  await button(page, "Time trial").click();
  await finish(page);
  await check("trial result");
  await button(page, "Home").click();
  await button(page, "Race now").click();
  await finish(page);
  await check("race result");
});
