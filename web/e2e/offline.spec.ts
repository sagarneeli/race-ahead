import { expect, test } from "@playwright/test";
import { button, finish, open, visitor } from "./play";

// Only the built site has the offline copy and the final file names.
test.skip(!process.env.BASE_URL, "needs the built site");
test.use({ serviceWorkers: "allow" });
test.beforeEach(({ page }, info) => visitor(page, info));

test("the site opens and races without a connection", async ({ page, context }) => {
  await open(page);
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await context.setOffline(true);
  await page.reload();
  // A track whose pictures this visit has not used.
  await page.getByRole("radio", { name: /^Summit Pass/ }).click({ force: true });
  await button(page, "Time trial").click();
  await finish(page);
  await expect(page.locator("#news")).toContainText("kept on this device");
});

test("files that browsers keep for a year have names that change with them", async ({ page, request }) => {
  const names: string[] = [];
  page.on("response", (r) => new URL(r.url()).pathname.startsWith("/assets/") && names.push(new URL(r.url()).pathname));
  await open(page);
  expect(names.length).toBeGreaterThan(20);
  expect(names.filter((n) => !/-[\w-]{8}\.\w+$/.test(n))).toEqual([]);
  expect((await request.get(names[0])).headers()["cache-control"] ?? "").toMatch(/max-age=31536000|^$/);
});
