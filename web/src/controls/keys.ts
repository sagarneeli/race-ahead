import type { Source } from "./index";

const KEYS: Record<string, string> = {
  ArrowLeft: "left", KeyA: "left",
  ArrowRight: "right", KeyD: "right",
  ArrowUp: "gas", KeyW: "gas",
  ArrowDown: "brake", KeyS: "brake",
  Space: "drift", KeyR: "reset",
  ShiftLeft: "nitro", ShiftRight: "nitro", KeyN: "nitro",
};

/** `when` says whether the race wants keys now. Menus need the same ones. */
export function keys(when: () => boolean): Source {
  const down = new Set<string>();
  let steer = 0;
  const press = (e: KeyboardEvent) => {
    const action = KEYS[e.code];
    if (!action || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.type === "keyup") return void down.delete(action);
    if (!when()) return;
    down.add(action);
    e.preventDefault();
  };
  const clear = () => down.clear();
  addEventListener("keydown", press);
  addEventListener("keyup", press);
  addEventListener("blur", clear);
  return {
    read() {
      // Keys are all or nothing, so the wheel moves over a moment.
      const want = (down.has("right") ? 1 : 0) - (down.has("left") ? 1 : 0);
      const rate = want === 0 || want * steer < 0 ? 0.16 : 0.075;
      steer += Math.max(-rate, Math.min(rate, want - steer));
      if (!down.size && !steer) return null;
      const on = (k: string) => (down.has(k) ? 1 : 0);
      return { steer, gas: on("gas"), brake: on("brake"), drift: down.has("drift"), reset: down.has("reset"), nitro: down.has("nitro") };
    },
    stop() {
      removeEventListener("keydown", press);
      removeEventListener("keyup", press);
      removeEventListener("blur", clear);
    },
  };
}
