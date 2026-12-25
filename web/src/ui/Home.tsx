import { Fragment, useEffect, useRef, useState } from "react";
import type { State } from "../engine/session";
import { byTouch, Switches } from "./options";
import { CarPicker, TrackPicker } from "./Picker";
import type { Track } from "./tracks";

const KEYS = [["Arrows, WASD", "Drive"], ["Shift", "Nitro"], ["Space", "Drift"], ["R", "Back to the road"], ["T", "Restart a time trial"], ["Esc", "Pause"]];
const TOUCH = [["Left side", "Drag to steer"], ["Gas", "Always on"], ["Brake", "Hold to slow down"], ["Drift", "Hold in a turn"], ["Nitro", "Hold for a boost"]];

export const NOTES: Partial<Record<State, string>> = {
  no3d: "This browser cannot show 3D. Try a newer browser, or turn on hardware acceleration in its settings.",
  failed: "The race did not load. Check your connection, then reload the page.",
};
export const Title = () => <h1>Race <span>Ahead</span></h1>;
export const Credit = () => (
  <p className="credit">
    Car model by Eric Chadwick, Darmstadt Graphics Group, changed, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>
  </p>
);

type Props = {
  state: State;
  note?: string;
  tracks: Track[];
  track: Track;
  car: number;
  /** A race was asked for and starts when the 3D view is there. */
  asked: boolean;
  onTrack(track: Track): void;
  onCar(car: number): void;
  onRace(): void;
  onTrial(): void;
  onBoard(): void;
};

export function Home({ state, note, tracks, track, car, asked, onTrack, onCar, onRace, onTrial, onBoard }: Props) {
  const [help, setHelp] = useState(false);
  const broken = state === "no3d" || state === "failed";
  return (
    <main className="menu">
      <Title />
      <TrackPicker tracks={tracks} chosen={track} onPick={onTrack} />
      <CarPicker chosen={car} onPick={onCar} />
      {byTouch && !broken && <Switches only={["tilt"]} />}
      {!broken && (
        <div className="go">
          <button className="main" disabled={asked} onClick={onRace}>{asked ? "Loading" : "Race now"}</button>
          <button className="other" disabled={asked} onClick={onTrial}>Time trial</button>
        </div>
      )}
      <div className="more">
        <button onClick={onBoard}>Leaderboard</button>
        <button onClick={() => setHelp(true)}>Controls</button>
      </div>
      <p className="note" role="status">{NOTES[state] ?? note}</p>
      <Credit />
      {help && <Controls onClose={() => setHelp(false)} />}
    </main>
  );
}

function Controls({ onClose }: { onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="controls" onCancel={(e) => (e.preventDefault(), onClose())}>
      <h2 id="controls">Controls</h2>
      <dl className="keys">
        {(byTouch ? TOUCH : KEYS).map(([key, does]) => <Fragment key={key}><dt>{key}</dt><dd>{does}</dd></Fragment>)}
      </dl>
      <Switches />
      <button className="main" autoFocus onClick={onClose}>Back</button>
    </dialog>
  );
}
