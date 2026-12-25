const KEY = "race-ahead-options";
const CHOICES = {
  line: { name: "Driving line", key: "KeyL", icon: '<path d="M5 21c0-9 14-8 14-18" stroke-dasharray="3.4 4.4"/>' },
  help: { name: "Braking help", key: "KeyB", icon: '<circle cx="12" cy="12" r="6"/><path d="M12 9v3.5M12 15v.01M4 6a10 10 0 0 0 0 12M20 6a10 10 0 0 1 0 12"/>' },
  sound: { name: "Sound", key: "KeyM", icon: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4.5 4.5 0 0 1 0 6M18 6a9 9 0 0 1 0 12"/>' },
};
type Name = keyof typeof CHOICES;
export type Options = Record<Name, boolean>;

/** Switches on the start screen and over the race. They show the same choices,
 *  which are kept on this device. */
export function options(places: HTMLElement[], changed: (o: Options) => void): Options {
  const now: Options = { line: true, help: true, sound: true };
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    for (const k of Object.keys(now) as Name[]) if (typeof kept[k] === "boolean") now[k] = kept[k];
  } catch {
    // Storage can be blocked. The switches still work for this visit.
  }
  const boxes: HTMLInputElement[] = [];
  const set = (name: Name, on: boolean) => {
    now[name] = on;
    for (const b of boxes) if (b.dataset.option === name) b.checked = on;
    try {
      localStorage.setItem(KEY, JSON.stringify(now));
    } catch {
      // As above.
    }
    changed(now);
  };
  for (const place of places) for (const [name, { name: label, key, icon }] of Object.entries(CHOICES)) {
    const box = Object.assign(document.createElement("input"), { type: "checkbox", checked: now[name as Name] });
    box.dataset.option = name;
    box.addEventListener("change", () => set(name as Name, box.checked));
    boxes.push(box);
    const wrap = document.createElement("label");
    wrap.title = `${label} (${key.slice(3)})`;
    wrap.insertAdjacentHTML("beforeend", `<svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg><span></span>`);
    wrap.querySelector("span")!.textContent = label;
    wrap.prepend(box);
    place.append(wrap);
  }
  addEventListener("keydown", (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const name = (Object.keys(CHOICES) as Name[]).find((k) => CHOICES[k].key === e.code);
    if (name) set(name, !now[name]);
  });
  return now;
}
