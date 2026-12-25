import type { Frames } from "../frames";

/** From full effects down to the plainest. */
export const QUALITY = [
  { pixels: 2, shadows: 2048, trees: 150, grass: true, drops: 1, spray: 1, mirror: true, film: true },
  { pixels: 1.5, shadows: 1024, trees: 90, grass: true, drops: 0.7, spray: 0.7, mirror: false, film: true },
  { pixels: 1.15, shadows: 1024, trees: 45, grass: false, drops: 0.5, spray: 0.5, mirror: false, film: false },
  { pixels: 0.85, shadows: 0, trees: 0, grass: false, drops: 0.3, spray: 0.25, mirror: false, film: false },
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
    // One hiccup makes three or four late pictures. More than that is a slow phone.
    if (frames.recentLate(90) > 0.06) {
      this.apply(++this.level);
      this.wait = 150; // let the new level settle first
    }
  }
}
