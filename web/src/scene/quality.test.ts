import { expect, it } from "vitest";
import { Frames } from "../frames";
import { Quality, sharpness } from "./quality";

/** The levels chosen while pictures come this many milliseconds apart. */
function levels(apart: number, pictures: number, from = 0) {
  const frames = new Frames();
  const seen: number[] = [];
  const quality = new Quality(from, (level) => seen.push(level));
  for (let i = 0; i < pictures; i++) {
    frames.add(i * apart, 1);
    quality.watch(frames);
  }
  return seen;
}

it("keeps full effects when pictures are on time", () => expect(levels(16.7, 2000)).toEqual([0]));
it("lowers effects on a slow phone, but never to the blurred level", () => expect(levels(33, 5000)).toEqual([0, 1, 2, 3]));
it("goes down within a few pictures without a graphics chip", () => expect(levels(600, 24)).toEqual([0, 1, 2, 3, 4]));

it("draws no more on a large window than on a phone without a graphics chip", () => {
  const drawn = (width: number, height: number) => width * height * sharpness(4, width, height, 2) ** 2;
  expect(drawn(915, 412)).toBeCloseTo(915 * 412 * 0.16);
  for (const [width, height] of [[1024, 768], [1440, 900], [3840, 2160]]) expect(drawn(width, height)).toBeLessThanOrEqual(90_001);
});
it("keeps large windows sharp with a graphics chip", () => expect(sharpness(3, 3840, 2160, 2)).toBe(0.85));
