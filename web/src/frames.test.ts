import { expect, it } from "vitest";
import { Frames } from "./frames";

it("counts late frames and the slowest work", () => {
  const f = new Frames();
  let t = 0;
  // 98 frames on time, one just inside the limit and one late.
  for (const gap of [...Array(98).fill(16.7), 24.9, 33.4]) {
    f.add((t += gap), 4);
  }
  for (let i = 0; i < 10; i++) f.add((t += 16.7), 15);
  const r = f.report(2);
  expect(r.late).toBeCloseTo(1 / 109, 4);
  expect(r.workP95).toBe(15);
  expect(r.quality).toBe(2);
  expect(r.seconds).toBeCloseTo(t / 1000, 0);
});

it("does not count a pause as a late frame", () => {
  const f = new Frames();
  f.add(0, 1);
  f.add(16, 1);
  f.skip();
  f.add(60000, 1);
  f.add(60016, 1);
  expect(f.report(0).late).toBe(0);
  expect(f.report(0).seconds).toBeLessThan(1);
});
