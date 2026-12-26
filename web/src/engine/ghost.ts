import { lapAbout } from "./pkg/race_wasm";
import { ask } from "./server";
import { load, save, toBytes, toText } from "./store";

/** A lap to race against. */
export type Ghost = { lap: Uint8Array; car: number; ms: number; sectors: number[]; whose: string };
/** This player's best lap on a track. `id` is there once the server has it. */
export type Best = { lap: string; car: number; ms: number; sectors: number[]; id?: string };

/** Laps are the largest thing kept here, and browsers allow about 5 MB. */
const MOST = 40;
const bests = () => load<Record<string, Best>>("bests", {});
export const bestOn = (code: string): Best | undefined => bests()[code];

export function keepBest(code: string, lap: Uint8Array, car: number, ms: number, sectors: number[]) {
  const { [code]: was, ...others } = bests();
  if (was && was.ms <= ms) return;
  // The server keeps the id of a player's lap when a better one replaces it.
  const now: Best = { lap: toText(lap), car, ms, sectors, id: was?.id };
  save("bests", Object.fromEntries([...Object.entries(others), [code, now]].slice(-MOST)));
}

export function markSent(code: string, id: string) {
  const all = bests();
  if (all[code]) save("bests", { ...all, [code]: { ...all[code], id } });
}

export const forgetBests = () => save("bests", {});

export function myGhost(code: string): Ghost | undefined {
  const best = bestOn(code);
  if (!best) return;
  const about = read(toBytes(best.lap));
  // Laps of an earlier version would come out differently now.
  return about?.ghost && { ...about.ghost, whose: "your best" };
}

/** The track of a lap, and its ghost unless an earlier version recorded it. */
export function read(lap: Uint8Array): { code: string; ghost?: Ghost } | undefined {
  try {
    const [code, car, ms, ...sectors] = lapAbout(lap) as [string, ...number[]];
    return { code, ghost: ms === undefined ? undefined : { lap, car, ms, sectors, whose: "this lap" } };
  } catch {
    return;
  }
}

export async function askLap(id: string, signal?: AbortSignal, slow?: () => void) {
  const lap = new Uint8Array(await (await ask("/v1/laps/" + encodeURIComponent(id), { signal }, slow)).arrayBuffer());
  return read(lap);
}
