import { playerName } from "./pkg/race_wasm";
import { load, save } from "./store";

/** The key owns this player's laps on the server. The name is three numbers. */
type Player = { key: string; name: [number, number, number] };

const under = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
const anyName = (): Player["name"] => [under(40), under(40), under(100)];

function player(): Player {
  const kept = load<Player | null>("player", null);
  if (kept && /^[0-9a-f]{64}$/.test(kept.key) && nameOf(kept.name)) return kept;
  const key = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
  const made = { key, name: anyName() };
  save("player", made);
  return made;
}
const nameOf = (n: unknown) => (Array.isArray(n) && n.length === 3 ? playerName(n[0], n[1], n[2]) : undefined);

export const playerKey = () => player().key;
export const myName = () => nameOf(player().name)!;
export const signature = () => ({ "x-player-key": player().key, "x-player-name": player().name.join("-") });

export function newName() {
  save("player", { ...player(), name: anyName() });
  return myName();
}

/** The next lap belongs to a new player. */
export const newPlayer = () => save("player", null);
