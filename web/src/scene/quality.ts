import type { Frames } from "../frames";

/** From full effects down to the plainest. */
export const QUALITY = [
  { pixels: 2, shadows: 2048, cars: true, trees: 150, grass: true, drops: 1, spray: 1, mirror: true, film: true },
  { pixels: 1.5, shadows: 1024, cars: true, trees: 90, grass: true, drops: 0.7, spray: 0.7, mirror: false, film: true },
  { pixels: 1.15, shadows: 1024, cars: true, trees: 45, grass: false, drops: 0.5, spray: 0.5, mirror: false, film: false },
  { pixels: 0.85, shadows: 0, cars: true, trees: 0, grass: false, drops: 0.3, spray: 0.25, mirror: false, film: false },
  // For computers that draw without a graphics chip. The picture is blurred, but it moves.
  { pixels: 0.4, shadows: 0, cars: false, trees: 0, grass: false, drops: 0.15, spray: 0.1, mirror: false, film: false },
] as const;
const PLAINEST = QUALITY.length - 1;

/** Pixels drawn for each one on the page. Without a graphics chip the time a
 *  picture takes depends only on its size, so a large window gets no more. */
export function sharpness(level: number, width: number, height: number, screen: number) {
  const most = level === PLAINEST ? Math.sqrt(90_000 / (width * height)) : Infinity;
  return Math.min(screen, QUALITY[level].pixels, most);
}

/** Whether the browser draws without a graphics chip. */
export function drawsSlowly(gl: WebGL2RenderingContext) {
  const names = gl.getExtension("WEBGL_debug_renderer_info");
  return /swiftshader|llvmpipe|software|basic render/i.test(String(gl.getParameter(names ? names.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
}

/** Lowers effects when pictures come late. It never raises them during a
 *  race, because going back and forth would show. */
export class Quality {
  private wait = 120;
  private since = 0;
  constructor(public level: number, private apply: (level: number) => void) {
    apply(level);
  }
  watch(frames: Frames) {
    this.wait--;
    this.since++;
    if (this.level === PLAINEST) return;
    const crawling = this.since > 4 && frames.recentLate(4, 100) === 1;
    // One hiccup makes three or four late pictures. More than that is a slow phone.
    const slow = this.wait <= 0 && this.level < PLAINEST - 1 && frames.recentLate(90) > 0.06;
    if (!crawling && !slow) return;
    this.apply(++this.level);
    this.wait = 150; // let the new level settle first
    this.since = 0;
  }
}
