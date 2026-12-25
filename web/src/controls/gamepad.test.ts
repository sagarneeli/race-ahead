import { describe, expect, it } from "vitest";
import { gamepad } from "./gamepad";

const pad = (axes: number[], held: Record<number, number> = {}) => ({ connected: true, mapping: "standard", axes, buttons: Array.from({ length: 17 }, (_, i) => ({ value: held[i] ?? 0, pressed: !!held[i] })) });

describe("gamepad", () => {
  it("steers with the stick, past a small dead zone, and drives with the triggers", () => {
    let now = pad([0.05, 0]);
    const source = gamepad(() => {}, () => [null, now] as never);
    expect(source.read()).toBeNull();
    now = pad([-1, 0], { 7: 0.5, 2: 1 });
    expect(source.read()).toEqual({ steer: -1, gas: 0.5, brake: 0, drift: false, reset: false, nitro: true });
    now = pad([0.5, 0], { 6: 1, 0: 1, 3: 1 });
    const c = source.read()!;
    expect(c.steer).toBeGreaterThan(0.2);
    expect(c.steer).toBeLessThan(0.5);
    expect(c).toMatchObject({ brake: 1, drift: true, reset: true });
  });
  it("pauses once for each press of Start", () => {
    let paused = 0;
    let now = pad([0], { 9: 1 });
    const source = gamepad(() => paused++, () => [now] as never);
    source.read();
    source.read();
    expect(paused).toBe(1);
    now = pad([0]);
    source.read();
    now = pad([0], { 9: 1 });
    source.read();
    expect(paused).toBe(2);
  });
  it("does nothing without a gamepad", () => expect(gamepad(() => {}, () => [null]).read()).toBeNull());
});
