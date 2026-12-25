import type { Frames } from "../frames";

/** From full effects down to the plainest. */
export const QUALITY = [
  { pixels: 2, shadows: 2048, plants: 1, drops: 1 },
  { pixels: 1.5, shadows: 1024, plants: 0.7, drops: 0.7 },
  { pixels: 1.15, shadows: 1024, plants: 0.45, drops: 0.5 },
  { pixels: 0.85, shadows: 0, plants: 0.3, drops: 0.3 },
] as const;

/** Lowers effects when pictures come late. It never raises them during a
 *  race, because going back and forth would show. */
export class Quality {
  private wait = 120;
  constructor(public level: number, private apply: (level: number) => void) {
    apply(level);
  }
  watch(frames: Frames) {
    if (--this.wait > 0 || this.level === QUALITY.length - 1) return;
    if (frames.recentLate(90) > 0.03) {
      this.apply(++this.level);
      this.wait = 150; // let the new level settle first
    }
  }
}
