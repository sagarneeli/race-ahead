import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { button, open, state, visitor } from "./play";

test.beforeEach(({ page }, info) => visitor(page, info));
const axe = async (page: Page, what: string) => {
  // Colors that are still changing would be judged halfway.
  await page.evaluate(() => Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished)));
  const found = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(found.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target + " " + n.any[0]?.message).join("; ")}`), what).toEqual([]);
};

/** Tab until the named control has focus. */
async function reach(page: Page, name: string | RegExp, role: "button" | "radio" | "checkbox" | "textbox" | "link" = "button") {
  const it = page.getByRole(role, { name, exact: true }).last();
  for (let i = 0; i < 60; i++) {
    if (await it.evaluate((e) => e === document.activeElement)) return it;
    await page.keyboard.press("Tab");
  }
  throw new Error(`Tab never reached ${name}`);
}

test("every menu works by keyboard alone", async ({ page }) => {
  await open(page);
  await reach(page, /^Harbor Loop/, "radio");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("radio", { name: /^Pine Switchbacks/ })).toBeChecked();
  await expect.poll(() => state(page), { timeout: 40_000 }).toBe("ready");
  await reach(page, "Settings");
  await page.keyboard.press("Enter");
  const line = await reach(page, "Driving line", "checkbox");
  await page.keyboard.press("Space");
  await expect(line).not.toBeChecked();
  await reach(page, "Back");
  await page.keyboard.press("Enter");
  await reach(page, "Make a track");
  await page.keyboard.press("Enter");
  await reach(page, "Describe your track", "textbox");
  await page.keyboard.type("snowy coast");
  await reach(page, "Read it");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("radio", { name: "Snow" })).toBeChecked();
  await reach(page, "Back");
  await page.keyboard.press("Enter");
  await reach(page, "Leaderboard");
  await page.keyboard.press("Enter");
  await reach(page, "Another name");
  const you = page.locator(".me b");
  const was = await you.textContent();
  await page.keyboard.press("Enter");
  await expect(you).not.toHaveText(was!);
  await reach(page, "Delete my laps");
  await page.keyboard.press("Enter");
  await expect(button(page, "Keep them")).toBeFocused();
  await page.keyboard.press("Escape");
  await reach(page, "Back");
  await page.keyboard.press("Enter");
  await reach(page, "Race now");
  await page.keyboard.press("Enter");
  await expect.poll(() => state(page)).toBe("racing");
});

test("every other screen passes axe", async ({ page }) => {
  await open(page);
  await button(page, "Settings").click();
  await axe(page, "settings");
  await button(page, "Back").click();
  await button(page, "Make a track").click();
  await page.getByRole("textbox").fill("foggy hills");
  await button(page, "Read it").click();
  await axe(page, "make a track");
  for (const path of ["/privacy", "/results"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await axe(page, path);
  }
});
