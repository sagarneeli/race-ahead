import type { Controls } from "./index";

/** The safe speed where the car will be in a moment, from the driving line. */
export function safeSpeed(guide: Float32Array, at: number, speed: number) {
  const n = guide.length / 2;
  const i = Math.floor((at + speed * 0.12) / 2) % n;
  return guide[((i + n) % n) * 2 + 1];
}

/** How hard to steer, -1 to 1, to follow the middle of the road from here. */
export function towardRoad(car: { x: number; z: number; heading: number; at: number; speed: number }, points: { x: number; z: number }[]) {
  const n = points.length;
  const aim = points[(((Math.floor(car.at / 2) + Math.round(3 + car.speed * 0.22)) % n) + n) % n];
  const off = Math.atan2(aim.z - car.z, aim.x - car.x) - car.heading;
  return Math.max(-1, Math.min(1, Math.atan2(Math.sin(off), Math.cos(off)) * 3));
}

/** Steers along the road where the driver does not. A full turn is always the driver's own. */
export const steeringHelp = (c: Controls, road: number): Controls => (c.drift ? c : { ...c, steer: Math.max(-1, Math.min(1, c.steer + road * (1 - Math.abs(c.steer)))) });

/** Lifts off and brakes for a corner that is coming too fast. It never steers,
 *  never speeds up, and keeps out of the way of a drift. */
export function brakingHelp(c: Controls, speed: number, safe: number): Controls {
  if (c.drift) return c;
  const over = speed - safe;
  if (over > 0) return { ...c, nitro: false, gas: 0, brake: Math.max(c.brake, Math.min(1, over * 0.35)) };
  return { ...c, nitro: c.nitro && over < -4, gas: Math.min(c.gas, -over * 0.65) };
}
