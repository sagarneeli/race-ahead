import { type FormEvent, useMemo, useRef, useState } from "react";
import { codeOf, readDescription } from "../engine/game";
import { ask } from "../engine/server";
import { load } from "../engine/store";
import { Map } from "./Picker";
import { about } from "./tracks";

/** Seven numbers in the order the engine uses, and the seed of the layout. */
export type Own = { settings: number[]; seed: number };
const NAMED = [["Scenery", ["Coast", "Forest", "Mountain"]], ["Weather", ["Clear", "Rain", "Fog", "Snow"]], ["Time", ["Day", "Dusk", "Night"]]] as const;
const LEVELS = [["Length", "short to long"], ["Hills", "flat to steep"], ["Corners", "wide to tight"], ["Width", "narrow to wide"]] as const;
const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];

export const codeOfOwn = (own: Own | undefined) => {
  if (!Array.isArray(own?.settings) || !own.settings.every((n) => Number.isInteger(n) && n >= 0 && n < 5)) return;
  return codeOf(own.settings, own.seed >>> 0);
};
export const lastOwn = () => load<Own | undefined>("own", undefined);

type Reply = { settings: Record<string, string | number>; source: "ai" | "words"; left_over: string[] };
/** The server's settings as numbers, or nothing if they are not what the game knows. */
function fromServer(s: Reply["settings"]) {
  const settings = [...NAMED.map(([name, all]) => all.findIndex((v) => v.toLowerCase() === s[name.toLowerCase()])), ...["length", "hills", "corners", "width"].map((k) => Number(s[k]))];
  return codeOfOwn({ settings, seed: 0 }) ? settings : undefined;
}

export function Describe({ onUse, onBack }: { onUse(own: Own): void; onBack(): void }) {
  const [own, setOwn] = useState<Own>(() => {
    const last = lastOwn();
    return codeOfOwn(last) ? last! : { settings: [0, 0, 0, 2, 2, 2, 2], seed: newSeed() };
  });
  const [text, setText] = useState("");
  const [said, say] = useState("");
  const [busy, setBusy] = useState(false);
  // A slow answer must not undo what was chosen while waiting.
  const turn = useRef(0);
  const code = useMemo(() => codeOfOwn(own)!, [own]);

  const choose = (i: number, value: number) => (turn.current++, setBusy(false), setOwn({ ...own, settings: own.settings.with(i, value) }));

  async function read(e: FormEvent) {
    e.preventDefault();
    const mine = ++turn.current;
    const words = readDescription(text.trim());
    const settings: number[] = words.slice(0, 7);
    let [understood, left]: [number, string[]] = [words[7], words.slice(8)];
    setOwn({ settings, seed: newSeed() });
    let ai = false;
    if (left.length) {
      setBusy(true);
      say(`Asking about ${list.format(left)}.`);
      try {
        const reply: Reply = await (await ask("/v1/tracks/describe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: text.trim() }) }, () => mine === turn.current && say("The server is waking up. You can already race or change the settings."))).json();
        const better = reply.source === "ai" && fromServer(reply.settings);
        if (mine === turn.current && better) {
          setOwn((o) => ({ ...o, settings: better }));
          ai = true;
        }
      } catch {
        // The words the game knows are enough to go on.
      }
      if (mine !== turn.current) return;
      setBusy(false);
    }
    if (ai) say("AI chose these settings. Change any of them.");
    else if (!understood) say("No words here describe a track, so these are the usual settings. Try “foggy forest with tight corners”.");
    else say(left.length ? `Read without AI. Not used: ${list.format(left)}.` : "Read without AI. Change anything you like.");
  }

  return (
    <main className="menu board">
      <header>
        <h2>Make a track</h2>
        <button className="other" onClick={onBack}>Back</button>
      </header>
      <form onSubmit={(e) => void read(e)}>
        <label htmlFor="words">Describe your track</label>
        <textarea
          id="words" rows={2} maxLength={200} value={text} placeholder="Rainy mountain hairpins at night" aria-describedby="words-note"
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && (e.preventDefault(), e.currentTarget.form!.requestSubmit())}
        />
        <button className="other" disabled={busy || !text.trim()}>Read it</button>
        <p id="words-note" className="soft small">Text with words the game does not know goes to the server, which may ask an AI. Leave out anything personal.</p>
      </form>
      <p className="note" role="status">{said}</p>
      <div className="preview"><Map code={code} /><p>{about({ key: "own", name: "", code })}</p><div className="more"><button onClick={() => setOwn({ ...own, seed: newSeed() })}>Another layout</button></div></div>
      <button className="main" onClick={() => onUse(own)}>Use this track</button>
      {NAMED.map(([name, all], i) => (
        <fieldset key={name} className="choice">
          <legend>{name}</legend>
          {all.map((v, n) => <label key={v}><input type="radio" name={name} checked={own.settings[i] === n} onChange={() => choose(i, n)} /><span>{v}</span></label>)}
        </fieldset>
      ))}
      <div className="levels">
        {LEVELS.map(([name, range], i) => (
          <fieldset key={name} className="choice">
            <legend>{name} <small>{range}</small></legend>
            {[1, 2, 3, 4, 5].map((n) => <label key={n}><input type="radio" name={name} aria-label={`${n} of 5`} checked={own.settings[i + 3] === n - 1} onChange={() => choose(i + 3, n - 1)} /><span>{n}</span></label>)}
          </fieldset>
        ))}
      </div>
    </main>
  );
}
const list = new Intl.ListFormat("en");
