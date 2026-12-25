import { describe, expect, it } from "vitest";
import { Loop } from "./loop";

function run(times: number[]) {
  const seen = { steps: 0, most: 0, draws: [] as number[], gaps: 0 };
  let now = 0;
  const loop = new Loop({
    step: () => now++,
    draw: (between) => seen.draws.push(between),
    onGap: () => seen.gaps++,
  });
  for (const t of times) {
    now = 0;
    loop.frame(t);
    seen.steps += now;
    seen.most = Math.max(seen.most, now);
  }
  return { ...seen, loop };
}
const every = (ms: number, count: number) => Array.from({ length: count }, (_, i) => 1000 + i * ms);

describe("Loop", () => {
  it("steps 60 times a second at any screen speed", () => {
    for (const hz of [60, 90, 120, 144]) {
      const { steps } = run(every(1000 / hz, hz * 10 + 1));
      expect(Math.abs(steps - 600), `${hz} Hz`).toBeLessThanOrEqual(1);
    }
  });

  it("runs at three quarters of its speed when slowed", () => {
    let steps = 0;
    const loop = new Loop({ step: () => steps++, draw: () => {}, onGap: () => {} });
    loop.rate = 0.75;
    for (const t of every(1000 / 60, 601)) loop.frame(t);
    expect(Math.abs(steps - 450)).toBeLessThanOrEqual(1);
  });

  it("draws at most 60 times a second", () => {
    const { draws } = run(every(1000 / 120, 1201));
    expect(draws.length).toBeGreaterThan(590);
    expect(draws.length).toBeLessThan(612);
    expect(draws.every((b) => b >= 0 && b <= 1)).toBe(true);
  });

  it("never runs more than 6 steps for one picture", () => {
    expect(run(every(200, 20)).most).toBeLessThanOrEqual(6);
  });

  it("does not jump after a long gap", () => {
    const { gaps, steps } = run([1000, 1016.7, 1033.4, 61000, 61016.7]);
    expect(gaps).toBe(1);
    expect(steps).toBeLessThanOrEqual(3);
  });

  it("still moves when every picture is very slow", () => {
    const { gaps, steps } = run(every(700, 21));
    expect(gaps).toBe(1);
    expect(steps).toBe(19 * 6);
  });

  it("continues from the same moment", () => {
    const { loop } = run([1000, 1016.7]);
    let steps = 0;
    loop.on.step = () => steps++;
    loop.pause();
    loop.frame(5000);
    loop.resume();
    loop.frame(90000);
    loop.frame(90016.7);
    expect(steps).toBeLessThanOrEqual(2);
  });
});
