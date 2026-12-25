import { expect, it } from "vitest";
import { Frames } from "../frames";
import { Quality } from "./quality";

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
