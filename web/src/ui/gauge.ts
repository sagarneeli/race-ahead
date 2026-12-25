/** Fastest speed that the dial shows, in km/h. */
export const DIAL = 240;
const GEARS = [0, 48, 86, 126, 166, 205];

/** A gear and how hard the engine turns in it, 0 to 1, for a speed in km/h. */
export function gear(speed: number) {
  const at = Math.max(1, GEARS.findLastIndex((g) => speed >= g) + 1);
  const [from, to] = [GEARS[at - 1], GEARS[at] ?? DIAL];
  return { gear: at, revs: Math.min(1, (at === 1 ? 0.2 : 0.5) + (at === 1 ? 0.8 : 0.5) * ((speed - from) / (to - from))) };
}

/** Minutes, seconds and hundredths: 1:04.37. */
export function lapTime(ms: number) {
  const h = Math.floor(ms / 10);
  return `${Math.floor(h / 6000)}:${String(Math.floor(h / 100) % 60).padStart(2, "0")}.${String(h % 100).padStart(2, "0")}`;
}
