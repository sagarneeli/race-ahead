import type { Controls } from "./index";

/** The safe speed where the car will be in a moment, from the driving line. */
export function safeSpeed(guide: Float32Array, at: number, speed: number) {
  const n = guide.length / 2;
  const i = Math.floor((at + speed * 0.12) / 2) % n;
  return guide[((i + n) % n) * 2 + 1];
}

/** Lifts off and brakes for a corner that is coming too fast. It never steers,
 *  never speeds up, and keeps out of the way of a drift. */
export function brakingHelp(c: Controls, speed: number, safe: number): Controls {
  if (c.drift) return c;
  const over = speed - safe;
  if (over > 0) return { ...c, nitro: false, gas: 0, brake: Math.max(c.brake, Math.min(1, over * 0.35)) };
  return { ...c, nitro: c.nitro && over < -4, gas: Math.min(c.gas, -over * 0.65) };
}
