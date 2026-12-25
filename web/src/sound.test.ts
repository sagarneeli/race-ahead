import { expect, test } from "vitest";
import { heard, skid } from "./sound";

test("tires are quiet in a clean corner and loud in a slide", () => {
  expect(skid({ slide: 0.5, brake: 0, speed: 40 })).toBe(0);
  expect(skid({ slide: -7, brake: 0, speed: 40 })).toBeGreaterThan(0.8);
  expect(skid({ slide: 0, brake: 1, speed: 40 })).toBeGreaterThan(0.2);
  expect(skid({ slide: 0, brake: 1, speed: 1 })).toBe(0);
});

test("the two nearest rivals are heard, from the side they are on", () => {
  // Facing +x, so +z is on the right.
  const me = { x: 0, z: 0, heading: 0, speed: 30 };
  const at = (x: number, z: number) => ({ x, z, heading: 0, speed: 30 });
  const [a, b, ...rest] = heard(me, [at(90, 0), at(0, 4), at(-12, -5)]);
  expect(rest).toEqual([]);
  expect(a.pan).toBeGreaterThan(0.5);
  expect(b.pan).toBeLessThan(0);
  expect(a.loud).toBeGreaterThan(b.loud);
});
