import { Fragment, useEffect, useRef, useState } from "react";
import { builtIn, engineReady, trackPoints } from "../engine/game";
import type { Session, State } from "../engine/session";
import { readCode, type Time } from "../scene/mood";
import { QUALITY } from "../scene/quality";
import { readPoints } from "../scene/road";
import { lapTime } from "./gauge";
import { Icon } from "./icons";
import { trackMap } from "./map";
import { Switches } from "./options";
import { Race, type RaceHandle, type Way } from "./Race";

const query = new URLSearchParams(location.search);
const number = (name: string, usual: number, most: number) => Math.min(most, Math.max(0, Number(query.get(name) ?? usual) || 0));
const byTouch = matchMedia("(pointer: coarse)").matches;
const WAYS: Partial<Record<Way, string>> = { touch: "Drag to steer", tilt: "Tilt to steer" };
const KEYS = [["Arrows, WASD", "Drive"], ["Shift", "Nitro"], ["Space", "Drift"], ["R", "Back to the road"], ["Esc", "Pause"]];
const PLACES = ["", "first", "second", "third", "fourth", "fifth", "sixth"];

export function App() {
  const [engine, setEngine] = useState<"loading" | "ready" | "failed">("loading");
  // Another race is a new race screen, so nothing of the last one stays.
  const [round, setRound] = useState(0);
  useEffect(() => {
    const font = document.fonts.load("800 40px 'Saira Variable'").catch(() => {});
    Promise.all([engineReady(), font]).then(() => setEngine("ready"), () => setEngine("failed"));
  }, []);
  if (engine !== "ready") return <Start state={engine === "failed" ? "failed" : "loading"} />;
  return <Round key={round} onAgain={() => setRound(round + 1)} />;
}

function Round({ onAgain }: { onAgain(): void }) {
  const tracks = builtIn();
  const pick = number("track", 1, 2) * 2;
  const code = query.get("code") ?? tracks[pick + 1];
  const race = useRef<RaceHandle>(null);
  const [state, setState] = useState<State>("loading");
  const [done, setDone] = useState<Session>();
  const laps = Math.max(1, number("laps", 3, 9));
  // The dark theme races daytime tracks by night. A track of your own keeps its time.
  const [hour] = useState<Time>(() => {
    const { time } = readCode(code);
    return time === "day" && !query.has("code") && matchMedia("(prefers-color-scheme: dark)").matches ? "night" : time;
  });
  return (
    <>
      <Race ref={race} code={code} car={0} mode={{ laps, rivals: 3 }} level={number("quality", 0, 3)} hour={hour} onState={setState} onFinish={setDone} onAgain={onAgain} />
      {["loading", "ready", "no3d", "failed"].includes(state) && (
        <Start state={state} name={query.has("code") ? "Your track" : tracks[pick]} code={code} hour={hour} laps={laps} onStart={(way) => void race.current?.start(way)} />
      )}
      {done && <Result session={done} onAgain={onAgain} />}
    </>
  );
}

const NOTES: Partial<Record<State, string>> = {
  no3d: "This browser cannot show 3D. Try a newer browser, or turn on hardware acceleration in its settings.",
  failed: "The race did not load. Check your connection, then reload the page.",
};

type StartProps = { state: State; name?: string; code?: string; hour?: Time; laps?: number; onStart?(way: Way): void };

function Start({ state, name, code, hour, laps, onStart }: StartProps) {
  const [way, setWay] = useState<Way>(byTouch ? "touch" : "keys");
  const [begun, setBegun] = useState(false);
  const map = useRef<HTMLCanvasElement>(null);
  const points = code ? readPoints(trackPoints(code)) : undefined;
  useEffect(() => {
    if (points) trackMap(map.current!, points, 6);
  }, [code]);
  const broken = state === "no3d" || state === "failed";
  return (
    <main id="menu">
      <h1>Race <span>Ahead</span></h1>
      {code && points && (
        <section className="event">
          <canvas id="preview" ref={map} aria-hidden="true" />
          <div>
            <h2>{name}</h2>
            <p className="soft">{about(code, hour, points.length * 2, laps ?? 3)}</p>
          </div>
        </section>
      )}
      {!broken && (
        <>
          {!byTouch && (
            <dl className="keys">
              {KEYS.map(([key, does]) => <Fragment key={key}><dt>{key}</dt><dd>{does}</dd></Fragment>)}
            </dl>
          )}
          {byTouch && <fieldset className="ways">
            <legend>Steering</legend>
            {(Object.entries(WAYS) as [Way, string][]).map(([w, text]) => (
              <label key={w}>
                <input type="radio" name="way" checked={way === w} onChange={() => setWay(w)} />
                <Icon name={w} />
                {text}
              </label>
            ))}
          </fieldset>}
          <Switches />
          <button className="main" disabled={state !== "ready" || begun} onClick={() => (setBegun(true), onStart?.(way))}>
            {state === "ready" ? "Start race" : "Loading"}
          </button>
        </>
      )}
      <p className="soft note" role="status">{NOTES[state]}</p>
      <p className="credit">
        Car model by Eric Chadwick, Darmstadt Graphics Group, changed, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>
      </p>
    </main>
  );
}

function about(code: string, hour: Time | undefined, metres: number, laps: number) {
  const { weather, time } = readCode(code);
  const sky = { clear: "Clear", rain: "Rain", fog: "Fog", snow: "Snow" }[weather];
  return `${(metres / 1000).toFixed(1)} km, ${laps} ${laps === 1 ? "lap" : "laps"}, 6 cars. ${sky} at ${{ day: "midday", dusk: "dusk", night: "night" }[hour ?? time]}.`;
}

function Result({ session, onAgain }: { session: Session; onAgain(): void }) {
  const { run, frames, quality, scene } = session;
  const r = frames.report(quality?.level ?? 0);
  const info = scene?.renderer.info.render ?? { triangles: 0, calls: 0 };
  const rows = [
    ["Race time", lapTime(run.clock)],
    ["Late pictures (goal under 1%)", `${(r.late * 100).toFixed(2)}%`],
    ["Work per picture, p95 (goal 12 ms)", `${r.workP95.toFixed(1)} ms`],
    ["Effects level", `${QUALITY.length - r.quality} of ${QUALITY.length}`],
    ["Screen", `${innerWidth}×${innerHeight} at ${devicePixelRatio.toFixed(2)}`],
    ["Drawing", `${Math.round(info.triangles / 1000)}k triangles, ${info.calls} calls`],
  ];
  return (
    <section id="result" className="sheet" aria-labelledby="result-title">
      <h2 id="result-title">{run.place() === 1 ? "You won" : `You finished ${PLACES[run.place()]}`}</h2>
      <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <button className="main" autoFocus onClick={onAgain}>Race again</button>
    </section>
  );
}
