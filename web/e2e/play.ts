import { expect, type Page, type TestInfo } from "@playwright/test";

/** The same address as the page when the containers are tested. */
export const API = process.env.API_URL ?? "http://localhost:5191";
export const HARBOR = 0;

/** Each test is another visitor, or they would share one limit. */
export const visitor = async (page: Page, info: TestInfo) => {
  await page.route(API + "/v1/**", (route) => route.continue({ headers: { ...route.request().headers(), "x-test-visitor": address(info) } }));
};
const address = (info: TestInfo) => "10.9." + (info.workerIndex % 250) + "." + ([...info.testId].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % 250);

export const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
export const state = (page: Page) => page.evaluate(() => (globalThis as any).raceAhead?.state as string | undefined);
export async function open(page: Page, path = "/?track=0&quality=3") {
  await page.goto(path);
  await expect.poll(() => state(page), { timeout: 40_000 }).toBe("ready");
}

/** Drives to the finish at once, through the same keys and steps as a person. */
export async function finish(page: Page, slower = 1) {
  await expect.poll(() => state(page), { timeout: 40_000 }).toBe("racing");
  await page.evaluate(async (slower) => {
    const { trackPoints } = (globalThis as any).raceAhead.kit;
    const game = (globalThis as any).raceAhead;
    const flat: Float32Array = trackPoints(game.run.setup.code);
    const n = flat.length / 8;
    const held = new Set<string>();
    const key = (code: string, on: boolean) => {
      if (held.has(code) === on) return;
      held[on ? "add" : "delete"](code);
      dispatchEvent(new KeyboardEvent(on ? "keydown" : "keyup", { code }));
    };
    for (let i = 0; i < 17_000 && game.state === "racing"; i++) {
      const [x, , z, heading, , , speed, , , at] = game.run.now;
      const here = ((Math.floor(at / 2) % n) + n) % n;
      const ahead = (m: number) => ((here + Math.round(m / 2)) % n) * 8;
      const t = ahead(6 + speed * 0.45);
      const want = Math.atan2(flat[t + 2] - z, flat[t] - x) - heading;
      const off = Math.atan2(Math.sin(want), Math.cos(want));
      key("ArrowRight", off > 0.04);
      key("ArrowLeft", off < -0.04);
      let safe = 60 * slower;
      for (let m = 0; m < 90; m += 4) safe = Math.min(safe, Math.sqrt(8 / Math.max(1e-4, Math.abs(flat[ahead(m) + 7])) + 12 * m));
      key("ArrowUp", speed < safe);
      key("ArrowDown", speed > safe + 2);
      game.step();
    }
    for (const code of [...held]) key(code, false);
  }, slower);
  await expect.poll(() => state(page)).toBe("finished");
}

/** Another player's lap on a built-in track, already on the board. */
export async function rival(page: Page, info: TestInfo, track = HARBOR, slower = 0.8) {
  const made = await page.evaluate(async ({ track, slower }) => {
    const { Race, builtIn, trackPoints } = (globalThis as any).raceAhead.kit;
    const code = builtIn()[track * 2 + 1];
    const run = new Race({ code, car: 1, laps: 0, rivals: 3, seed: 1 });
    const flat: Float32Array = trackPoints(code);
    const n = flat.length / 8;
    for (let i = 0; i < 17_000 && run.phase !== 2; i++) {
      const [x, , z, heading, , , speed, , , at] = run.now;
      const here = ((Math.floor(at / 2) % n) + n) % n;
      const ahead = (m: number) => ((here + Math.round(m / 2)) % n) * 8;
      const t = ahead(6 + speed * 0.45);
      const want = Math.atan2(flat[t + 2] - z, flat[t] - x) - heading;
      const off = Math.atan2(Math.sin(want), Math.cos(want));
      let safe = 60 * slower;
      for (let m = 0; m < 90; m += 4) safe = Math.min(safe, Math.sqrt(8 / Math.max(1e-4, Math.abs(flat[ahead(m) + 7])) + 12 * m));
      run.step({ steer: Math.max(-1, Math.min(1, off * 4)), gas: speed < safe ? 1 : 0, brake: speed > safe + 2 ? 1 : 0, drift: false, reset: false, nitro: false });
    }
    return { code, lap: Array.from(run.lap() as Uint8Array) };
  }, { track, slower });
  const key = Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
  const reply = await page.request.post(API + "/v1/laps", { data: Buffer.from(made.lap), headers: { "content-type": "application/octet-stream", "x-player-key": key, "x-player-name": "38-15-42", "x-test-visitor": address(info) } });
  expect(reply.status()).toBe(200);
  return { ...(await reply.json()), ...made } as { id: string; ms: number; rank: number; code: string; lap: number[] };
}
