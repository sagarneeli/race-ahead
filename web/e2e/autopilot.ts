import type { Page } from "@playwright/test";

/** Steers with the arrow keys along the road, like a careful player. */
export async function autopilot(page: Page) {
  await page.evaluate(async () => {
    const { trackPoints } = await import(/* @vite-ignore */ "/src/engine/game.ts" as string);
    const game = (globalThis as any).raceAhead;
    const flat: Float32Array = trackPoints(game.run.setup.code);
    const n = flat.length / 8;
    const held = new Set<string>();
    const key = (code: string, on: boolean) => {
      if (held.has(code) === on) return;
      held[on ? "add" : "delete"](code);
      dispatchEvent(new KeyboardEvent(on ? "keydown" : "keyup", { code }));
    };
    setInterval(() => {
      const [x, , z, heading, , , speed, , , at] = game.run.now;
      const here = ((Math.floor(at / 2) % n) + n) % n;
      const ahead = (m: number) => ((here + Math.round(m / 2)) % n) * 8;
      const t = ahead(6 + speed * 0.45);
      const want = Math.atan2(flat[t + 2] - z, flat[t] - x) - heading;
      const off = Math.atan2(Math.sin(want), Math.cos(want));
      key("ArrowRight", off > 0.04);
      key("ArrowLeft", off < -0.04);
      let safe = 60;
      for (let m = 0; m < 90; m += 4) safe = Math.min(safe, Math.sqrt(8 / Math.max(1e-4, Math.abs(flat[ahead(m) + 7])) + 2 * 6 * m));
      key("ArrowUp", speed < safe);
      key("ArrowDown", speed > safe + 2);
    }, 30);
  });
}
