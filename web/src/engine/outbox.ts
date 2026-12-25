import { read, markSent } from "./ghost";
import { signature } from "./player";
import { ask, Refusal } from "./server";
import { load, save, toBytes, toText } from "./store";

/** What the server said about a lap, or why it has not said anything yet. */
export type News =
  | { kind: "sending" | "waking" }
  | { kind: "waiting" | "refused"; reason: string }
  | { kind: "done"; id: string; ms: number; rank: number | null; best: number };
type Waiting = { n: string; lap: string };

const MOST = 20;
const queue = () => load<Waiting[]>("queue", []);
const news = new Map<string, News>();
const watchers = new Set<() => void>();
let timer = 0;
let tries = 0;
let busy = false;

function tell(n: string, what: News) {
  news.set(n, what);
  watchers.forEach((w) => w());
}
export const newsOf = (n: string) => news.get(n);
export function watchNews(changed: () => void) {
  watchers.add(changed);
  return () => void watchers.delete(changed);
}

/** Keeps a finished lap until the server has it. Gives back its number here. */
export function queueLap(lap: Uint8Array) {
  const n = String(Date.now()) + Math.random().toString(36).slice(2, 8);
  save("queue", [...queue(), { n, lap: toText(lap) }].slice(-MOST));
  tell(n, { kind: "sending" });
  void sendQueued();
  return n;
}

/** Sends waiting laps, oldest first. Two open tabs take turns. */
export async function sendQueued() {
  if (busy) return;
  busy = true;
  clearTimeout(timer);
  try {
    // Locks are missing on plain http, as when testing over the home network.
    await (navigator.locks ? navigator.locks.request("race-ahead-queue", sendAll) : sendAll());
  } finally {
    busy = false;
  }
}

async function sendAll() {
  for (let next = queue()[0]; next; next = queue()[0]) {
    const { n, lap } = next;
    const done = () => save("queue", queue().filter((w) => w.n !== n));
    tell(n, { kind: "sending" });
    try {
      const reply = await ask("/v1/laps", { method: "POST", body: toBytes(lap), headers: { ...signature(), "content-type": "application/octet-stream" } }, () => tell(n, { kind: "waking" }));
      const said = (await reply.json()) as { id: string; ms: number; rank: number | null; best: number };
      done();
      tries = 0;
      const about = read(toBytes(lap));
      if (about) markSent(about.code, said.id);
      tell(n, { kind: "done", ...said });
    } catch (e) {
      const why = e instanceof Refusal ? e : new Refusal("offline");
      if (!why.passes) {
        done();
        tell(n, { kind: "refused", reason: why.reason });
        continue;
      }
      for (const w of queue()) tell(w.n, { kind: "waiting", reason: why.reason });
      const seconds = Math.max(why.wait, Math.min(300, 8 * 2 ** tries++));
      timer = window.setTimeout(() => void sendQueued(), seconds * 1000);
      return;
    }
  }
}

addEventListener("online", () => void sendQueued());

/** Deletes this player's laps on the server, then the ones still waiting here. */
export async function deleteLaps(slow?: () => void) {
  await ask("/v1/players/me", { method: "DELETE", headers: signature() }, slow);
  save("queue", []);
}
