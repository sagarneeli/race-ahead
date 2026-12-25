import type { Source } from "./index";

const DEAD = 0.12;
/** Buttons of the standard layout. */
const BUTTON = { drift: 0, nitro: [2, 5], reset: 3, brake: 6, gas: 7, start: 9 };

/** The stick steers, the triggers are the pedals. Start pauses. */
export function gamepad(pause: () => void, all = () => navigator.getGamepads?.() ?? []): Source {
  let held = false;
  return {
    read() {
      const pad = [...all()].find((p) => p?.connected && p.mapping === "standard");
      if (!pad) return null;
      const on = (i: number) => pad.buttons[i]?.value ?? 0;
      const start = on(BUTTON.start) > 0.5;
      if (start && !held) pause();
      held = start;
      const x = pad.axes[0] ?? 0;
      const past = Math.max(0, Math.abs(x) - DEAD) / (1 - DEAD);
      const c = {
        // A gentle curve, so small corrections stay small.
        steer: Math.sign(x) * past ** 1.4 || 0, gas: on(BUTTON.gas), brake: on(BUTTON.brake),
        drift: on(BUTTON.drift) > 0.5, reset: on(BUTTON.reset) > 0.5, nitro: BUTTON.nitro.some((b) => on(b) > 0.5),
      };
      return Object.values(c).some(Boolean) ? c : null;
    },
    stop() {},
  };
}
