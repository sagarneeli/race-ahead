import { useEffect, useState } from "react";
import { askLap, type Ghost } from "../engine/ghost";
import { Refusal } from "../engine/server";
import type { State } from "../engine/session";
import { lapTime } from "./gauge";
import { Credit, NOTES, Title } from "./Home";
import { byTouch, Switches } from "./options";
import { CarPicker } from "./Picker";
import { about, CARS, type Track } from "./tracks";

/** What went wrong with a lap that somebody else drove. */
export const LOST = {
  not_found: "This lap is no longer here. Its driver deleted it, or it was kept for 30 days.",
  old: "This lap comes from an earlier version of the game, so its ghost cannot be raced any more.",
  later: "The lap could not be fetched. Check your connection, then try again.",
};
export const whyLost = (e: unknown) => (e instanceof Refusal && !e.passes ? LOST.not_found : LOST.later);

/** Fetches the lap behind a challenge link. */
export function Fetching({ id, onLap, onHome }: { id: string; onLap(code: string, ghost: Ghost): void; onHome(): void }) {
  const [said, say] = useState("Getting the lap.");
  const [stuck, setStuck] = useState(false);
  const [tries, again] = useState(0);
  useEffect(() => {
    const stop = new AbortController();
    say("Getting the lap.");
    setStuck(false);
    askLap(id, stop.signal, () => stop.signal.aborted || say("The server is waking up. This can take a minute.")).then(
      (lap) => {
        if (stop.signal.aborted) return;
        if (lap?.ghost) onLap(lap.code, lap.ghost);
        else (say(lap ? LOST.old : LOST.not_found), setStuck(true));
      },
      (e) => stop.signal.aborted || (say(whyLost(e)), setStuck(true)),
    );
    return () => stop.abort();
  }, [id, tries]);
  return (
    <main className="menu">
      <Title />
      <p className="note" role="status">{said}</p>
      {said === LOST.later && <button className="main" onClick={() => again(tries + 1)}>Try again</button>}
      <button className={stuck && said !== LOST.later ? "main" : "other"} onClick={onHome}>Go to the start</button>
    </main>
  );
}

type Props = { state: State; track: Track; ghost: Ghost; car: number; asked: boolean; onCar(car: number): void; onRace(): void; onHome(): void };

export const Challenge = ({ state, track, ghost, car, asked, onCar, onRace, onHome }: Props) => (
  <main className="menu">
    <Title />
    <section className="dare">
      <h2>{track.name}</h2>
      <p className="soft">{about(track)}</p>
      <p>Beat <b>{lapTime(ghost.ms)}</b>, driven in {CARS[ghost.car].name}.</p>
    </section>
    <CarPicker chosen={car} onPick={onCar} />
    {byTouch && <Switches only={["tilt"]} />}
    <div className="go">
      <button className="main" disabled={asked || !!NOTES[state]} onClick={onRace}>{asked ? "Loading" : "Race this ghost"}</button>
      <button className="other" onClick={onHome}>Home</button>
    </div>
    <p className="note" role="status">{NOTES[state]}</p>
    <Credit />
  </main>
);
