import type { Source } from "./index";

/** Pixels from where the thumb landed to full steering. */
const REACH = 70;

/** Drag anywhere on `area` to steer. Buttons brake, drift, boost and reset. The car
 *  accelerates by itself. */
export function touch(area: HTMLElement, buttons: { brake: HTMLElement; drift: HTMLElement; reset: HTMLElement; nitro: HTMLElement }): Source {
  const stop = new AbortController();
  const on = { signal: stop.signal };
  let finger: number | null = null;
  let from = 0;
  let steer = 0;
  const held = { brake: false, drift: false, reset: false, nitro: false };

  area.addEventListener("pointerdown", (e) => {
    if (finger !== null) return;
    finger = e.pointerId;
    from = e.clientX;
    area.setPointerCapture(finger);
  }, on);
  area.addEventListener("pointermove", (e) => {
    if (e.pointerId !== finger) return;
    const off = (e.clientX - from) / REACH;
    // The middle follows a thumb that goes past full steering, so turning
    // back answers at once.
    if (Math.abs(off) > 1) from = e.clientX - Math.sign(off) * REACH;
    steer = Math.max(-1, Math.min(1, off));
  }, on);
  const lift = (e: PointerEvent) => {
    if (e.pointerId !== finger) return;
    finger = null;
    steer = 0;
  };
  area.addEventListener("pointerup", lift, on);
  area.addEventListener("pointercancel", lift, on);

  for (const name of ["brake", "drift", "reset", "nitro"] as const) {
    const set = (v: boolean) => () => void (held[name] = v);
    buttons[name].addEventListener("pointerdown", set(true), on);
    for (const end of ["pointerup", "pointercancel", "pointerleave"]) buttons[name].addEventListener(end, set(false), on);
  }
  return {
    read: () => ({ steer, gas: held.brake ? 0 : 1, brake: held.brake ? 1 : 0, drift: held.drift, reset: held.reset, nitro: held.nitro }),
    stop: () => stop.abort(),
  };
}
