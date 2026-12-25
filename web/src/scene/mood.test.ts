import { expect, test } from "vitest";
import { moodOf, readCode } from "./mood";

/** The first two characters for a place, weather and time, as the engine writes them. */
const code = (place: number, weather: number, time: number) => {
  const bits = (place << 8) | (weather << 6) | (time << 4);
  const letters = "0123456789abcdefghjkmnpqrstvwxyz";
  return letters[bits >> 5] + letters[bits & 31] + "00000000";
};

test("reads the place, weather and time from a code", () => {
  expect(readCode(code(0, 0, 0))).toEqual({ place: "coast", weather: "clear", time: "day" });
  expect(readCode(code(1, 1, 1))).toEqual({ place: "forest", weather: "rain", time: "dusk" });
  expect(readCode(code(2, 3, 2))).toEqual({ place: "mountain", weather: "snow", time: "night" });
});

test("rain wets the road, and headlights come on after day", () => {
  expect(moodOf(code(1, 1, 1))).toMatchObject({ wet: 1, lamps: 1, sky: "overcast" });
  expect(moodOf(code(0, 0, 0))).toMatchObject({ wet: 0, lamps: 0, sky: "clear" });
});
