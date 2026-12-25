import { describe, expect, it } from "vitest";
import { tiltToSteer } from "./tilt";

const G = 9.81;
/** How gravity reads when the phone is held in landscape, leaned back by
 *  `back` degrees and turned right by `right` degrees. */
function held(landscape: "left" | "right", back: number, right: number) {
  const [b, r] = [back, right].map((d) => (d * Math.PI) / 180);
  const across = G * Math.sin(r); // along the short way of the turn
  const up = G * Math.cos(r) * Math.cos(b);
  const out = G * Math.cos(r) * Math.sin(b);
  return landscape === "left" ? { x: up, y: across, z: out } : { x: -up, y: -across, z: out };
}

describe("tiltToSteer", () => {
  for (const way of ["left", "right"] as const) {
    it(`turns right when the phone turns right, landscape ${way}`, () => {
      const level = held(way, 40, 0);
      expect(tiltToSteer(held(way, 40, 15), level, way, 1)).toBeCloseTo(0.46, 1);
      expect(tiltToSteer(held(way, 40, -15), level, way, 1)).toBeCloseTo(-0.46, 1);
      expect(tiltToSteer(held(way, 40, 60), level, way, 1)).toBe(1);
    });
  }

  it("ignores small tilts", () => {
    const level = held("left", 40, 0);
    expect(tiltToSteer(held("left", 40, 1.5), level, "left", 1)).toBe(0);
    expect(tiltToSteer(held("left", 60, 0), level, "left", 1)).toBe(0);
  });

  it("works from any resting position", () => {
    for (const back of [5, 45, 80, 120]) {
      const resting = held("left", back, 8);
      expect(tiltToSteer(resting, resting, "left", 1)).toBe(0);
      expect(tiltToSteer(held("left", back, 28), resting, "left", 1)).toBeGreaterThan(0.55);
      expect(tiltToSteer(held("left", back, -12), resting, "left", 1)).toBeLessThan(-0.55);
    }
  });

  it("turns more with higher sensitivity", () => {
    const [level, a] = [held("left", 40, 0), held("left", 40, 10)];
    expect(tiltToSteer(a, level, "left", 1.5)).toBeGreaterThan(tiltToSteer(a, level, "left", 1));
  });

  it("gives nothing when the sensor gives nothing", () => {
    expect(tiltToSteer({ x: 0, y: 0, z: 0 }, held("left", 40, 0), "left", 1)).toBe(0);
  });
});
