import { expect, test } from "vitest";
import { gear, lapTime } from "./gauge";

test("gears go up with speed and the revs drop at each change", () => {
  expect(gear(0)).toEqual({ gear: 1, revs: 0.2 });
  expect(gear(47.9).revs).toBeGreaterThan(0.99);
  expect(gear(48)).toEqual({ gear: 2, revs: 0.5 });
  expect(gear(300)).toEqual({ gear: 6, revs: 1 });
});

test("lap times read as minutes, seconds and hundredths", () => {
  expect(lapTime(64379)).toBe("1:04.37");
  expect(lapTime(0)).toBe("0:00.00");
  expect(lapTime(600050)).toBe("10:00.05");
});
