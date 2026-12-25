import type { Source } from "./index";

export type Force = { x: number; y: number; z: number };
/** Which way the top of the phone points when it is held in landscape. */
export type Landscape = "left" | "right";

const DEAD = 2;
const FULL = 30;

/** Degrees that the phone is turned like a wheel, right being positive. It
 *  uses only the pull along the wide side of the screen, so it works the same
 *  however far back the phone leans. */
function turned(f: Force, landscape: Landscape) {
  const size = Math.hypot(f.x, f.y, f.z);
  if (size < 1) return null;
  const across = (landscape === "left" ? f.y : -f.y) / size;
  return (Math.asin(Math.max(-1, Math.min(1, across))) * 180) / Math.PI;
}

export function tiltToSteer(sample: Force, neutral: Force, landscape: Landscape, sensitivity: number) {
  const [now, level] = [turned(sample, landscape), turned(neutral, landscape)];
  if (now === null || level === null) return 0;
  const off = now - level;
  const past = Math.max(0, Math.abs(off) - DEAD) * sensitivity;
  return Math.min(1, past / (FULL - DEAD)) * Math.sign(off);
}

const landscapeNow = (): Landscape => ((screen.orientation?.angle ?? Number(window.orientation)) === 90 ? "left" : "right");

/** iPhones report the pull of gravity with the opposite sign. */
const SIGN = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) ? -1 : 1;

export type Tilt = Source & {
  /** Makes the way the phone is held now the straight-ahead position. */
  level(): void;
};

/** Asks for the sensor where that is needed. Null when it is refused or the
 *  device has none. Must be called from a tap. */
export async function tilt(sensitivity: () => number): Promise<Tilt | null> {
  const motion = globalThis.DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> } | undefined;
  if (!motion) return null;
  if (motion.requestPermission && (await motion.requestPermission().catch(() => "denied")) !== "granted") return null;

  let force: Force | null = null;
  let neutral: Force | null = null;
  const listen = (e: DeviceMotionEvent) => {
    const a = e.accelerationIncludingGravity;
    if (a?.x == null || a.y == null || a.z == null) return;
    const next = { x: a.x * SIGN, y: a.y * SIGN, z: a.z * SIGN };
    // Smooths out shaking hands and bumps.
    force = force ? { x: mix(force.x, next.x), y: mix(force.y, next.y), z: mix(force.z, next.z) } : next;
  };
  addEventListener("devicemotion", listen);
  const seen = await new Promise<boolean>((done) => {
    const started = performance.now();
    const check = () => (force ? done(true) : performance.now() - started > 1000 ? done(false) : setTimeout(check, 50));
    check();
  });
  if (!seen) {
    removeEventListener("devicemotion", listen);
    return null;
  }
  return {
    level: () => void (neutral = force),
    read() {
      if (!force) return null;
      neutral ??= force;
      return { steer: tiltToSteer(force, neutral, landscapeNow(), sensitivity()), gas: 0, brake: 0, drift: false, reset: false, nitro: false };
    },
    stop: () => removeEventListener("devicemotion", listen),
  };
}

const mix = (a: number, b: number) => a + (b - a) * 0.35;
