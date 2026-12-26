import { useEffect, useRef, useState } from "react";
import { keepOffline, useBack } from "../app";
import { engineReady } from "../engine/game";
import { type Ghost, myGhost } from "../engine/ghost";
import { sendQueued } from "../engine/outbox";
import type { Mode, State } from "../engine/session";
import { load, save } from "../engine/store";
import { Board } from "./Board";
import { Challenge, Fetching } from "./Challenge";
import { codeOfOwn, Describe, lastOwn, type Own } from "./Describe";
import { Home, NOTES, Title } from "./Home";
import { options } from "./options";
import { Privacy } from "./Privacy";
import { Race, type RaceHandle } from "./Race";
import { type Done, finished, Result } from "./Result";
import { Results } from "./Results";
import { Settings } from "./Settings";
import { everyTrack, hourOf, type Track, trackOf } from "./tracks";

const query = new URLSearchParams(location.search);
const number = (name: string, usual: number, most: number) => Math.min(most, Math.max(0, Math.floor(Number(query.get(name) ?? usual)) || 0));
const MENU: State[] = ["loading", "ready", "no3d", "failed"];

const PAGES: Record<string, () => React.ReactNode> = { "/privacy": Privacy, "/results": Results };

export function App() {
  const Page = PAGES[location.pathname.replace(/\/$/, "")];
  return Page ? <Page /> : <Play />;
}

function Play() {
  const [engine, setEngine] = useState<"loading" | "ready" | "failed">("loading");
  useEffect(() => {
    const font = document.fonts.load("800 40px 'Saira Variable'").catch(() => {});
    Promise.all([engineReady(), font]).then(() => (setEngine("ready"), void sendQueued()), () => setEngine("failed"));
  }, []);
  if (engine === "ready") return <Game />;
  return <main className="menu"><Title /><p className="note" role="status">{engine === "failed" ? NOTES.failed : ""}</p></main>;
}

/** What the address asks for: `/t/{track code}`, `/c/{lap id}`, or neither. */
function readLink() {
  const [, kind, what = ""] = location.pathname.match(/\/(t|c)\/([^/]+)\/?$/) ?? [];
  return { lap: kind === "c" ? what : undefined, code: kind === "t" ? what : query.get("code") ?? undefined };
}

const ownTrack = (own: Own | undefined): Track | undefined => {
  const code = codeOfOwn(own);
  return code ? { key: "own", name: "Your track", code } : undefined;
};

type Choice = { track: Track["key"]; car: number };

function Game() {
  const race = useRef<RaceHandle>(null);
  const [listed, setListed] = useState(everyTrack);
  const [own, setOwn] = useState(() => ownTrack(lastOwn()));
  const tracks = own ? [...listed, own] : listed;
  const [link] = useState(readLink);
  const [linked] = useState(() => (link.code ? trackOf(link.code, tracks) : undefined));
  const [choice] = useState(() => load<Partial<Choice>>("choice", {}));
  const [track, setTrack] = useState<Track>(() => linked ?? tracks.find((t) => t.key === (query.has("track") ? String(number("track", 0, 2)) : choice.track)) ?? tracks[0]);
  const [car, setCar] = useState(() => ([0, 1, 2].includes(choice.car!) ? choice.car! : 0));
  /** The lap of a challenge link, until it is here. */
  const [awaited, setAwaited] = useState(link.lap);
  const [dare, setDare] = useState<Ghost>();
  const [screen, setScreen] = useState<"home" | "board" | "make" | "settings">("home");
  const [noTilt, setNoTilt] = useState(false);
  const [state, setState] = useState<State>("loading");
  const [asked, setAsked] = useState(false);
  const [done, setDone] = useState<Done>();

  const keep = (next: Partial<Choice>) => save("choice", { track: track.key, car, ...next });
  const pickTrack = (t: Track) => {
    if (t.code !== track.code) setState("loading");
    setTrack(t);
    setAsked(false);
    if (t.key !== "shared") keep({ track: t.key });
  };
  // The day can change while the game stays open. A race is left alone until the menu.
  useEffect(() => {
    const look = () => {
      if (document.hidden || !MENU.includes(state) || awaited || dare) return;
      const next = everyTrack();
      if (next[0].code === listed[0].code) return;
      setListed(next);
      if (track.key === "today") pickTrack(next[0]);
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  });
  const pickCar = (c: number) => (setCar(c), keep({ car: c }));

  const against = (): Mode => ({ laps: Math.max(1, number("laps", 3, 9)), rivals: options.now.rivals });
  const trial = (ghost = myGhost(track.code)): Mode => ({ laps: 0, rivals: 0, ghost });
  const start = async (mode: Mode | Promise<Mode>) => {
    setAsked(true);
    try {
      await race.current!.start(mode);
    } catch (e) {
      setAsked(false);
      throw e;
    }
  };
  const changed = (next: State) => {
    setState(next);
    // Only now, so that the copy never slows the way to the first race.
    if (next === "ready") keepOffline();
    if (next === "racing") (setAsked(false), setDone(undefined), setScreen("home"));
  };
  const leave = () => {
    setDone(undefined);
    race.current?.leave();
  };
  const home = () => {
    if (link.lap) history.replaceState(null, "", "/" + location.search);
    setAwaited(undefined);
    setDare(undefined);
    leave();
  };

  useBack(() => {
    if (awaited || dare || state === "finished") home();
    else if (!MENU.includes(state)) race.current?.pause();
    else if (screen !== "home") setScreen("home");
    else return false;
    return true;
  });

  if (awaited) {
    return <Fetching id={awaited} onHome={home} onLap={(code, ghost) => {
      setTrack(trackOf(code, tracks)!);
      setDare(ghost);
      setAwaited(undefined);
    }} />;
  }
  const menu = MENU.includes(state);
  const back = () => setScreen("home");
  const refused = noTilt ? "This phone gives no tilt readings. Drag to steer instead." : "";
  const shown = track.key === "shared" ? [...tracks, track] : linked?.key === "shared" ? [...tracks, linked] : tracks;
  return (
    <>
      <Race key={track.code} ref={race} code={track.code} car={car} level={number("quality", 0, 3)} hour={hourOf(track)} onState={changed} onFinish={(s) => setDone(finished(s))} onAgain={() => race.current!.again()} onHome={home} onNoTilt={setNoTilt} />
      {menu && (screen === "settings" ? (
        <Settings note={refused} onBack={back} />
      ) : screen === "make" ? (
        <Describe onBack={back} onUse={(made) => {
          const next = ownTrack(made)!;
          save("own", made);
          setOwn(next);
          pickTrack(next);
          back();
        }} />
      ) : screen === "board" ? (
        <Board track={track} onBack={back} onGhost={(ghost) => start(ghost.then((g) => trial(g)))} />
      ) : dare ? (
        <Challenge state={state} track={track} ghost={dare} car={car} asked={asked} onCar={pickCar} onRace={() => void start(trial(dare))} onHome={home} />
      ) : (
        <Home
          state={state} tracks={shown} track={track} car={car} asked={asked}
          note={link.code && !linked ? "That link is not a track. Pick one here instead." : refused}
          onTrack={pickTrack} onCar={pickCar} onRace={() => void start(against())} onTrial={() => void start(trial())}
          onBoard={() => setScreen("board")} onMake={() => setScreen("make")} onSettings={() => setScreen("settings")}
        />
      ))}
      {state === "finished" && done && (
        <Result
          done={done} onHome={home} onBoard={() => (leave(), setScreen("board"))}
          // The player's own ghost may be a better lap now. Another driver's stays.
          onAgain={() => race.current!.again(done.trial ? trial(done.ghost && done.ghost.whose !== "your best" ? done.ghost : undefined) : against())}
        />
      )}
    </>
  );
}
