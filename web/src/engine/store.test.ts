import { beforeEach, expect, it, vi } from "vitest";
import { load, save } from "./store";

const kept = new Map<string, string>();
let full = false;
beforeEach(() => {
  kept.clear();
  full = false;
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, text: string) => {
      if (full) throw new DOMException("full", "QuotaExceededError");
      kept.set(key, text);
    },
  });
});

it("reads what was saved last when the storage is full", () => {
  save("queue", ["first"]);
  full = true;
  save("queue", ["first", "second"]);
  expect(load("queue", [])).toEqual(["first", "second"]);
});

it("reads from the storage again once it takes a value", () => {
  full = true;
  save("choice", 1);
  full = false;
  save("choice", 2);
  // Another tab.
  kept.set("race-ahead-choice", "3");
  expect(load("choice", 0)).toBe(3);
});
