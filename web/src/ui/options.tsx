import { useSyncExternalStore } from "react";
import { ACTIONS, type Keys, USUAL } from "../controls/keys";
import { load, save } from "../engine/store";
import { Icon } from "./icons";

export const byTouch = matchMedia("(pointer: coarse)").matches;
const CHOICES = {
  line: { name: "Driving line", key: "KeyL" },
  help: { name: "Braking help", key: "KeyB" },
  sound: { name: "Sound", key: "KeyM" },
  tilt: { name: "Steer by tilting", key: "" },
  steer: { name: "Steering help", key: "" },
  slow: { name: "Slower speed", key: "" },
  buzz: { name: "Vibration", key: "" },
};
export type Switch = keyof typeof CHOICES;
const NAMES = Object.keys(CHOICES) as Switch[];
const SHOWN: Switch[] = byTouch ? ["line", "help", "sound", "tilt"] : ["line", "help", "sound"];
/** Keys that already do something else. */
export const TAKEN = ["Escape", "Tab", "Enter", "KeyP", "KeyT", ...NAMES.map((n) => CHOICES[n].key)];

export type Options = Record<Switch, boolean> & {
  /** Easy, medium, hard, or adaptive. */
  rivals: number;
  /** How far a tilt turns the wheel. */
  tiltPower: number;
  keys: Keys;
};

let now: Options = { line: true, help: true, sound: true, tilt: false, steer: false, slow: false, buzz: true, rivals: 3, tiltPower: 1, keys: USUAL };
{
  // Only what still makes sense is taken from an earlier visit.
  const kept = load<Partial<Options>>("options", {}) ?? {};
  for (const n of NAMES) if (typeof kept[n] === "boolean") now[n] = kept[n];
  if ([0, 1, 2, 3].includes(kept.rivals!)) now.rivals = kept.rivals!;
  if ([0.7, 1, 1.4].includes(kept.tiltPower!)) now.tiltPower = kept.tiltPower!;
  const all = ACTIONS.flatMap((a) => (Array.isArray(kept.keys?.[a]) && kept.keys[a].length ? kept.keys[a] : [null]));
  if (all.every((c) => typeof c === "string") && new Set(all).size === all.length) now.keys = kept.keys!;
}
const watchers = new Set<() => void>();

/** The driver's choices, kept on this device. */
export const options = {
  get now() {
    return now;
  },
  set<K extends keyof Options>(name: K, value: Options[K]) {
    now = { ...now, [name]: value };
    save("options", now);
    watchers.forEach((w) => w());
  },
  watch(changed: () => void) {
    watchers.add(changed);
    return () => void watchers.delete(changed);
  },
};
export const useOptions = () => useSyncExternalStore(options.watch, () => now);

addEventListener("keydown", (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || (e.target as Element).matches?.("textarea")) return;
  const name = NAMES.find((k) => CHOICES[k].key === e.code);
  if (name) options.set(name, !now[name]);
});

export function Switches({ round = false, only = SHOWN, name: group = "Driving options" }: { round?: boolean; only?: Switch[]; name?: string }) {
  const chosen = useOptions();
  return (
    <div className={round ? "switches round" : "switches"} role="group" aria-label={group}>
      {only.map((name) => (
        <label key={name} title={byTouch || !CHOICES[name].key ? undefined : `${CHOICES[name].name} (${CHOICES[name].key.slice(3)})`}>
          <input type="checkbox" checked={chosen[name]} onChange={(e) => options.set(name, e.target.checked)} />
          <Icon name={name} />
          <span>{CHOICES[name].name}</span>
        </label>
      ))}
    </div>
  );
}
