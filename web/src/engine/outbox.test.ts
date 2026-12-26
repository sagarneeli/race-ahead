import { beforeEach, expect, it, vi } from "vitest";

// The real module needs a browser to load.
vi.mock("./pkg/race_wasm", () => ({ playerName: () => "Swift Heron 42", lapAbout: () => ["track", 0, 60_000, 1, 2, 3] }));

const kept = new Map<string, string>();
const calls: { method: string; key: string; body?: Uint8Array; answer(reply: Response): void }[] = [];
const lapSaid = () => Response.json({ id: "a", ms: 60_000, rank: 1, best: 60_000 });
const soon = () => new Promise((done) => setTimeout(done));

async function fresh() {
  vi.resetModules();
  vi.stubEnv("VITE_API_URL", "http://api");
  return { ...(await import("./outbox")), ...(await import("./ghost")), ...(await import("./player")) };
}

beforeEach(() => {
  kept.clear();
  calls.length = 0;
  vi.stubGlobal("localStorage", { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, text: string) => kept.set(key, text) });
  vi.stubGlobal("addEventListener", () => {});
  vi.stubGlobal("window", globalThis);
  // As over plain http, where there are no locks.
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("fetch", (_: string, init: RequestInit) => new Promise<Response>((answer) => {
    calls.push({ method: init.method!, body: init.body as Uint8Array, key: (init.headers as Record<string, string>)["x-player-key"], answer });
  }));
});

it("deletes laps only after the one on its way has arrived", async () => {
  const { queueLap, deleteLaps, bestOn, keepBest, playerKey } = await fresh();
  const was = playerKey();
  keepBest("track", new Uint8Array([1]), 0, 60_000, []);
  queueLap(new Uint8Array([1]));
  queueLap(new Uint8Array([2]));
  await soon();
  const deleted = deleteLaps();
  await soon();
  expect(calls.map((c) => c.method)).toEqual(["POST"]);
  calls[0].answer(lapSaid());
  await soon();
  expect(calls.map((c) => c.method)).toEqual(["POST", "DELETE"]);
  expect(calls[1].key).toBe(was);
  calls[1].answer(new Response(null, { status: 204 }));
  await deleted;
  await soon();
  expect(calls).toHaveLength(2);
  expect(bestOn("track")).toBeUndefined();
  expect(playerKey()).not.toBe(was);
});

it("keeps waiting laps and the player when the server cannot delete", async () => {
  const { queueLap, deleteLaps, playerKey } = await fresh();
  const was = playerKey();
  queueLap(new Uint8Array([1]));
  queueLap(new Uint8Array([2]));
  await soon();
  const deleted = deleteLaps();
  calls[0].answer(lapSaid());
  await soon();
  calls[1].answer(Response.json({ reason: "unavailable" }, { status: 503 }));
  await expect(deleted).rejects.toThrow("unavailable");
  await soon();
  // The lap that was still waiting goes on its way.
  expect(calls.map((c) => c.method)).toEqual(["POST", "DELETE", "POST"]);
  expect(calls[2].body).toEqual(new Uint8Array([2]));
  expect(playerKey()).toBe(was);
});

it("keeps a lap that could not be sent before a failed deletion", async () => {
  const { queueLap, deleteLaps } = await fresh();
  const offline = () => Response.json({ reason: "unavailable" }, { status: 503 });
  queueLap(new Uint8Array([1]));
  await soon();
  calls[0].answer(offline());
  await soon();
  const deleted = deleteLaps();
  await soon();
  calls[1].answer(offline());
  await expect(deleted).rejects.toThrow("unavailable");
  await soon();
  expect(calls[2]?.body).toEqual(new Uint8Array([1]));
});

it("keeps the best laps of the tracks driven last", async () => {
  const { bestOn, keepBest } = await fresh();
  const lap = (code: string, ms = 60_000) => keepBest(code, new Uint8Array([1]), 0, ms, []);
  for (let i = 0; i < 40; i++) lap("track " + i);
  lap("track 0", 59_000);
  lap("new");
  expect(bestOn("track 0")?.ms).toBe(59_000);
  expect(bestOn("new")).toBeDefined();
  expect(bestOn("track 1")).toBeUndefined();
  expect(bestOn("track 2")).toBeDefined();
});
