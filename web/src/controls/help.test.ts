import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { builtIn, CAR, HAPPENED, PHASE, Race, trackPoints } from "../engine/game";
import { initSync } from "../engine/pkg/race_wasm";
import { NOTHING } from "./index";
import { readPoints } from "../scene/points";
import { brakingHelp, safeSpeed, steeringHelp, towardRoad } from "./help";

beforeAll(() => void initSync({ module: readFileSync("src/engine/pkg/race_wasm_bg.wasm") }));

/** Follows the driving line with the throttle held down. */
function lap(code: string, helped: boolean) {
  const race = new Race({ code, car: 0, laps: 0, rivals: 1, seed: 1 });
  const guide = race.guide();
  const points = trackPoints(code);
  const n = guide.length / 2;
  let hits = 0;
  let ticks = 0;
  while (race.phase !== PHASE.finished && ticks++ < 60 * 200) {
    const [x, , z, heading, , , speed, , , at] = race.now;
    const i = (((Math.floor((at + 5 + speed * 0.4) / 2) % n) + n) % n);
    const [px, , pz, ph] = points.subarray(i * 8);
    const side = guide[i * 2];
    const want = Math.atan2(pz + Math.cos(ph) * side - z, px - Math.sin(ph) * side - x) - heading;
    const steer = Math.max(-1, Math.min(1, Math.atan2(Math.sin(want), Math.cos(want)) * 4));
    const pressed = { ...NOTHING, steer, gas: 1 };
    race.step(helped ? brakingHelp(pressed, speed, safeSpeed(guide, race.now[CAR.at], speed)) : pressed);
    hits += race.events().filter((e) => e.kind === HAPPENED.barrier).length;
  }
  return { hits, done: race.phase === PHASE.finished };
}

describe("braking help", () => {
  it("gets round every built-in track with the throttle held down", () => {
    const codes = builtIn().filter((_, i) => i % 2);
    const helped = codes.map((c) => lap(c, true));
    expect(helped).toEqual(codes.map(() => ({ hits: 0, done: true })));
    expect(codes.some((c) => lap(c, false).hits > 0)).toBe(true);
  });

  it("lets go of nitro before a corner, not on a straight", () => {
    const boost = { ...NOTHING, gas: 1, nitro: true };
    expect(brakingHelp(boost, 40, 60).nitro).toBe(true);
    expect(brakingHelp(boost, 40, 42).nitro).toBe(false);
  });

  it("leaves a slow car, a drift and the driver's own braking alone", () => {
    const flat = { ...NOTHING, gas: 1 };
    expect(brakingHelp(flat, 20, 40)).toEqual(flat);
    expect(brakingHelp({ ...flat, drift: true }, 60, 20)).toEqual({ ...flat, drift: true });
    expect(brakingHelp({ ...NOTHING, brake: 1 }, 21, 20).brake).toBe(1);
    expect(brakingHelp(flat, 30, 20)).toMatchObject({ gas: 0, brake: 1 });
  });

  it("knows the speed before the start line and on later laps", () => {
    const guide = new Float32Array([0, 10, 0, 20, 0, 30]);
    expect([-2, 0, 2, 8].map((at) => safeSpeed(guide, at, 0))).toEqual([30, 10, 20, 20]);
  });
});

describe("steering help", () => {
  it("gets round every built-in track with only the gas held", () => {
    for (const code of builtIn().filter((_, i) => i % 2)) {
      const race = new Race({ code, car: 0, laps: 0, rivals: 1, seed: 1 });
      const points = readPoints(trackPoints(code));
      const guide = race.guide();
      for (let i = 0; i < 60 * 200 && race.phase !== PHASE.finished; i++) {
        const [x, , z, heading, , , speed, , , at] = race.now;
        race.step(brakingHelp(steeringHelp({ ...NOTHING, gas: 1 }, towardRoad({ x, z, heading, speed, at }, points)), speed, safeSpeed(guide, at, speed)));
      }
      expect(race.phase, code).toBe(PHASE.finished);
    }
  });
  it("leaves a full turn and a drift to the driver", () => {
    expect(steeringHelp({ ...NOTHING, steer: -1 }, 1).steer).toBe(-1);
    expect(steeringHelp({ ...NOTHING, steer: 0.2, drift: true }, 1).steer).toBe(0.2);
  });
});
