import { useSyncExternalStore } from "react";
import { Icon } from "./icons";

const KEY = "race-ahead-options";
const CHOICES = {
  line: { name: "Driving line", key: "KeyL" },
  help: { name: "Braking help", key: "KeyB" },
  sound: { name: "Sound", key: "KeyM" },
  tilt: { name: "Steer by tilting", key: "" },
};
type Name = keyof typeof CHOICES;
const NAMES = Object.keys(CHOICES) as Name[];
export type Options = Record<Name, boolean>;

export const byTouch = matchMedia("(pointer: coarse)").matches;
const SHOWN = NAMES.filter((k) => k !== "tilt" || byTouch);
let now: Options = { line: true, help: true, sound: true, tilt: false };
try {
  const kept = JSON.parse(localStorage.getItem(KEY) ?? "{}");
  for (const k of NAMES) if (typeof kept[k] === "boolean") now[k] = kept[k];
} catch {
  // Storage can be blocked. The switches still work for this visit.
}
const watchers = new Set<() => void>();

/** The driver's choices, kept on this device. */
export const options = {
  get now() {
    return now;
  },
  set(name: Name, on: boolean) {
    now = { ...now, [name]: on };
    try {
      localStorage.setItem(KEY, JSON.stringify(now));
    } catch {
      // As above.
    }
    watchers.forEach((w) => w());
  },
  watch(changed: () => void) {
    watchers.add(changed);
    return () => void watchers.delete(changed);
  },
};

addEventListener("keydown", (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  const name = NAMES.find((k) => CHOICES[k].key === e.code);
  if (name) options.set(name, !now[name]);
});

export function Switches({ round = false, only = SHOWN }: { round?: boolean; only?: Name[] }) {
  const chosen = useSyncExternalStore(options.watch, () => now);
  return (
    <div className={round ? "switches round" : "switches"} role="group" aria-label="Driving options">
      {only.map((name) => (
        <label key={name} title={byTouch ? undefined : `${CHOICES[name].name} (${CHOICES[name].key.slice(3)})`}>
          <input type="checkbox" checked={chosen[name]} onChange={(e) => options.set(name, e.target.checked)} />
          <Icon name={name} />
          <span>{CHOICES[name].name}</span>
        </label>
      ))}
    </div>
  );
}
