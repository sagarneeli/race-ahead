import { useEffect, useRef, useState } from "react";
import { askLap, bestOn, forgetBests, type Ghost } from "../engine/ghost";
import { deleteLaps } from "../engine/outbox";
import { myName, newName, newPlayer } from "../engine/player";
import { askBoard, type Board as Laps, type BoardLap, Refusal } from "../engine/server";
import { LOST, whyLost } from "./Challenge";
import { lapTime } from "./gauge";
import { Icon } from "./icons";
import { CARS, type Track } from "./tracks";

const WAKING = "The server is waking up. This can take a minute.";
const day = new Intl.DateTimeFormat(undefined, { weekday: "long", hour: "numeric", minute: "2-digit" });

type Props = { track: Track; onGhost(ghost: Promise<Ghost>): Promise<void>; onBack(): void };

export function Board({ track, onGhost, onBack }: Props) {
  const [board, setBoard] = useState<Laps>();
  const [said, say] = useState("Getting the laps.");
  const [failed, setFailed] = useState(false);
  const [tries, again] = useState(0);
  const [name, setName] = useState(myName);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  // Kept through the reload that follows a deletion.
  const after = useRef("");
  const mine = bestOn(track.code)?.id;

  useEffect(() => {
    const stop = new AbortController();
    const here = (then: () => void) => stop.signal.aborted || then();
    setFailed(false);
    if (!after.current) say("Getting the laps.");
    askBoard(track.code, stop.signal, () => here(() => say(WAKING))).then(
      (b) => here(() => {
        setBoard(b);
        say(after.current || (b.laps.length ? "" : "No laps yet. Yours could be the first."));
        after.current = "";
      }),
      (e) => here(() => {
        const none = e instanceof Refusal && e.reason === "not_found";
        setFailed(!none);
        say(after.current || (none ? "Only the listed tracks have a leaderboard. Send a friend your lap instead." : "The leaderboard could not be reached. You can still race, and your laps are kept."));
        after.current = "";
      }),
    );
    return () => stop.abort();
  }, [track.code, tries]);

  async function race(lap: BoardLap) {
    setBusy(true);
    try {
      await onGhost(askLap(lap.id, undefined, () => say(WAKING)).then((l) => {
        if (!l?.ghost) throw new Error(LOST.old);
        return { ...l.ghost, whose: lap.name };
      }));
    } catch (e) {
      say(e instanceof Refusal ? whyLost(e) : LOST.old);
      setBusy(false);
    }
  }

  async function remove() {
    setAsking(false);
    setBusy(true);
    try {
      await deleteLaps(() => say(WAKING));
      forgetBests();
      newPlayer();
      setName(myName());
      after.current = "Your laps are deleted, here and on the server. You have a new name.";
      say(after.current);
      again(tries + 1);
    } catch {
      say("Your laps were not deleted, because the server could not be reached. Try again in a minute.");
    }
    setBusy(false);
  }

  return (
    <main className="menu board">
      <header>
        <div>
          <h2>{track.name}</h2>
          <p className="soft">One lap from a rolling start.{board?.closes ? ` Open until ${day.format(board.closes * 1000)}.` : ""}</p>
        </div>
        <button className="other" onClick={onBack}>Back</button>
      </header>
      <div className="me">
        <p>You are <b>{name}</b></p>
        <div className="more">
          <button onClick={() => setName(newName())}>Another name</button>
          <button disabled={busy} onClick={() => setAsking(true)}>Delete my laps</button>
        </div>
      </div>
      {said && <p className="note" role="status">{said}</p>}
      {failed && <button className="other" onClick={() => again(tries + 1)}>Try again</button>}
      {!!board?.laps.length && (
        <ol>
          {board.laps.map((lap, i) => (
            <li key={lap.id} data-lap={lap.id} className={lap.id === mine ? "mine" : undefined}>
              <span className="rank">{i + 1}</span>
              <span className="who"><b>{lap.name}</b> <small>{lap.id === mine && "You, "}{lap.sample && "Sample by the computer, "}{CARS[lap.car]?.name}</small></span>
              <span className="time">{lapTime(lap.ms)}</span>
              <button disabled={busy} aria-label={`Race the ghost of ${lap.name}, ${lapTime(lap.ms)}`} title="Race this ghost" onClick={() => void race(lap)}><Icon name="ghost" /></button>
            </li>
          ))}
        </ol>
      )}
      <p className="soft small">The server drives every lap again to check it. That proves the lap is possible, not who drove it.</p>
      {asking && <Sure onYes={() => void remove()} onNo={() => setAsking(false)} />}
    </main>
  );
}

function Sure({ onYes, onNo }: { onYes(): void; onNo(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Opening a dialog moves the focus to its first button, which here deletes.
    dialog.current!.showModal();
    keep.current!.focus();
  }, []);
  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="sure" onCancel={(e) => (e.preventDefault(), onNo())}>
      <h2 id="sure">Delete your laps?</h2>
      <p>This removes your laps from every leaderboard and your best times from this device. It cannot be undone.</p>
      <button className="main" onClick={onYes}>Delete my laps</button>
      <button ref={keep} className="other" onClick={onNo}>Keep them</button>
    </dialog>
  );
}
