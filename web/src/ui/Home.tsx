import type { State } from "../engine/session";
import { byTouch, Switches } from "./options";
import { CarPicker, TrackPicker } from "./Picker";
import type { Track } from "./tracks";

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
  onMake(): void;
  onSettings(): void;
};

export function Home({ state, note, tracks, track, car, asked, onTrack, onCar, onRace, onTrial, onBoard, onMake, onSettings }: Props) {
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
        <button onClick={onMake}>Make a track</button>
        <button onClick={onSettings}>Settings</button>
      </div>
      <p className="note" role="status">{NOTES[state] ?? note}</p>
      <p className="credit"><a href="/results">How close the rivals race</a> <a href="/privacy">Privacy</a></p>
      <Credit />
    </main>
  );
}
