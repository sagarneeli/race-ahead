import { Fragment, useEffect, useState } from "react";
import { type Action, ACTIONS, actionOf, USUAL } from "../controls/keys";
import { byTouch, options, Switches, TAKEN, useOptions } from "./options";

const TOUCH = [["Left side", "Drag to steer"], ["Gas", "Always on"], ["Brake", "Hold to slow down"], ["Drift", "Hold in a turn"], ["Nitro", "Hold for a boost"]];
const FIXED = [["T", "Restart a time trial"], ["Esc", "Pause"]];
const DOES: Record<Action, [name: string, already: string]> = {
  gas: ["Gas", "is already the gas"],
  brake: ["Brake", "is already the brake"],
  left: ["Steer left", "already steers left"],
  right: ["Steer right", "already steers right"],
  drift: ["Drift", "already drifts"],
  nitro: ["Nitro", "is already the nitro"],
  reset: ["Back to the road", "already goes back to the road"],
};
const RIVALS = [["Adaptive", 3], ["Easy", 0], ["Medium", 1], ["Hard", 2]] as const;
const TILT = [["Gentle", 0.7], ["Normal", 1], ["Strong", 1.4]] as const;

const ARROWS: Record<string, string> = { ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right" };
export const keyName = (code: string) => ARROWS[code] ?? code.replace(/^(Key|Digit)|(?<=^(Shift|Control|Alt))(Left|Right)$/g, "").replace(/(?<=[a-z])(?=[A-Z0-9])/g, " ");
const either = new Intl.ListFormat("en", { type: "disjunction" });

export function Settings({ note, onBack }: { note: string; onBack(): void }) {
  const chosen = useOptions();
  return (
    <main className="menu board">
      <header>
        <h2>Settings</h2>
        <button className="other" autoFocus onClick={onBack}>Back</button>
      </header>
      <section>
        <h3>Help while driving</h3>
        <Switches name="Help while driving" only={["line", "help", "steer", "slow"]} />
        <p className="soft small">Laps with steering help or slower speed are not ranked.</p>
      </section>
      <Choice name="Rivals" options={RIVALS} chosen={chosen.rivals} onPick={(v) => options.set("rivals", v)} />
      <section>
        {byTouch && <h3>Phone</h3>}
        <Switches name={byTouch ? "Phone" : "Sound"} only={byTouch ? ["sound", "buzz", "tilt"] : ["sound"]} />
        <p className="note" role="status">{note}</p>
      </section>
      {byTouch && (
        <>
          <Choice name="Tilt steering" options={TILT} chosen={chosen.tiltPower} onPick={(v) => options.set("tiltPower", v)} />
          <p className="soft small">Hold the phone how you like when the race starts. That becomes straight ahead.{!("lock" in (screen.orientation ?? {})) && " Turn on the rotation lock, so the screen does not turn with you."}</p>
        </>
      )}
      <section>
        <h3>{byTouch ? "Touch" : "Keys"}</h3>
        {byTouch ? <List rows={TOUCH} /> : <Keys />}
      </section>
      <p className="soft small">A game controller works too: stick to steer, triggers for gas and brake, A to drift, X for nitro, Y to go back to the road, Start to pause.</p>
    </main>
  );
}

const List = ({ rows }: { rows: string[][] }) => <dl className="keys">{rows.map(([key, does]) => <Fragment key={key}><dt>{key}</dt><dd>{does}</dd></Fragment>)}</dl>;

function Choice({ name, options: all, chosen, onPick }: { name: string; options: readonly (readonly [string, number])[]; chosen: number; onPick(value: number): void }) {
  return (
    <fieldset className="choice">
      <legend>{name}</legend>
      {all.map(([label, value]) => <label key={label}><input type="radio" name={name} checked={value === chosen} onChange={() => onPick(value)} /><span>{label}</span></label>)}
    </fieldset>
  );
}

function Keys() {
  const { keys } = useOptions();
  const [asking, ask] = useState<Action>();
  const [said, say] = useState("");

  useEffect(() => {
    if (!asking) return;
    const [name] = DOES[asking];
    say(`Press a key for ${name.toLowerCase()}. Escape keeps the old one.`);
    const heard = (e: KeyboardEvent) => {
      // Tab moves on, as everywhere else.
      if (e.code === "Tab") return void (ask(undefined), say(""));
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.code === "Escape") return void (ask(undefined), say(""));
      const other = actionOf(keys, e.code);
      if (other && other !== asking) return say(`${keyName(e.code)} ${DOES[other][1]}. Press another key.`);
      if (!e.code || TAKEN.includes(e.code) || e.code.startsWith("Meta")) return say(`${keyName(e.code) || "That key"} does something else. Press another key.`);
      options.set("keys", { ...keys, [asking]: [e.code] });
      say(`${name} is now ${keyName(e.code)}.`);
      ask(undefined);
    };
    addEventListener("keydown", heard, true);
    return () => removeEventListener("keydown", heard, true);
  }, [asking, keys]);

  return (
    <>
      <div className="binds">
        {ACTIONS.map((a) => {
          const now = either.format(new Set(keys[a].map(keyName)));
          return <button key={a} aria-label={`${DOES[a][0]}: ${asking === a ? "press a key" : now}`} data-asking={asking === a} onClick={() => ask(a)} onBlur={() => ask((was) => (was === a ? undefined : was))}><span>{DOES[a][0]}</span><b>{asking === a ? "Press a key" : now}</b></button>;
        })}
      </div>
      <p className="note" role="status">{said}</p>
      <List rows={FIXED} />
      {keys !== USUAL && <div className="more"><button onClick={() => (options.set("keys", USUAL), say("The usual keys are back."))}>Use the usual keys</button></div>}
    </>
  );
}
