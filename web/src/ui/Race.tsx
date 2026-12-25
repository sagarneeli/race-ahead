import { type Ref, useEffect, useImperativeHandle, useRef, useState } from "react";
import { touch } from "../controls/touch";
import { tilt } from "../controls/tilt";
import type { Setup } from "../engine/game";
import { Session, type State } from "../engine/session";
import type { Time } from "../scene/mood";
import { Hud, HudNumbers } from "./Hud";
import { Pads } from "./Pads";
import { Hint, Pause } from "./Pause";

export type Way = "keys" | "touch" | "tilt";
export type Mode = { laps: number; rivals: number };
export type RaceHandle = {
  /** Call from a tap: sound, full screen and tilt all need one. */
  start(way: Way): Promise<void>;
};
type Props = {
  code: string;
  car: number;
  mode: Mode;
  /** Changes the rivals' small differences. */
  seed?: number;
  /** Effects to begin with, 0 being the fullest. */
  level?: number;
  /** Races at another time of day than the track's own. Only the light changes. */
  hour?: Time;
  onState?(state: State): void;
  onFinish(session: Session): void;
  onAgain(): void;
  ref?: Ref<RaceHandle>;
};

const byTouch = matchMedia("(pointer: coarse)").matches;
const RUNNING: State[] = ["racing", "paused", "upright", "resuming", "rebuilding", "lost"];

/** The race itself: the road, the numbers over it, and what interrupts it. */
export function Race({ code, car, mode, seed = 7, level = 0, hour, onState, onFinish, onAgain, ref }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const steer = useRef<HTMLDivElement>(null);
  const session = useRef<Session>(null);
  const numbers = useRef<HudNumbers>(null);
  const [{ state, count }, show] = useState<{ state: State; count: number }>({ state: "loading", count: 0 });
  const [noTilt, setNoTilt] = useState(false);
  const running = RUNNING.includes(state);

  useEffect(() => {
    const setup: Setup = { code, car, seed, ...mode };
    const s = new Session(setup, { level, hour }, () => {
      show({ state: s.state, count: s.count });
      onState?.(s.state);
      if (s.state === "finished") onFinish(s);
    }, () => numbers.current?.draw());
    session.current = s;
    Object.assign(globalThis, { raceAhead: s.debug });
    void s.load(host.current!);
    return () => s.end();
    // A race never changes its track or rules once it is loaded. Give it a new
    // key for another one.
  }, []);

  useEffect(() => {
    if (running) numbers.current ??= new HudNumbers(session.current!.run);
  }, [running]);

  useImperativeHandle(ref, () => ({
    async start(way) {
      const s = session.current!;
      const sources = [];
      if (byTouch) {
        const get = (id: string) => document.getElementById(id)!;
        // iPhones allow tilt only straight after a tap, so it is asked first.
        const tilted = way === "tilt" ? await tilt(() => 1) : null;
        if (tilted) sources.push(tilted);
        setNoTilt(way === "tilt" && !tilted);
        await document.documentElement.requestFullscreen?.().catch(() => {});
        await (screen.orientation as unknown as { lock?: (o: string) => Promise<void> })?.lock?.("landscape").catch(() => {});
        sources.push(touch(steer.current!, { brake: get("brake"), drift: get("drift"), reset: get("reset"), nitro: get("nitro") }));
      }
      s.start(sources);
    },
  }));

  const s = session.current;
  return (
    <div className={byTouch ? "touch" : undefined}>
      <div ref={host} />
      <div id="steer" ref={steer} />
      <Hud hidden={!running} note={noTilt ? "No tilt here: drag to steer" : "Get ready"} count={state === "resuming" ? count : 0} onPause={() => s?.pause()} />
      {byTouch && <Pads hidden={!running} />}
      {state === "paused" && <Pause onResume={() => s?.resume()} onAgain={onAgain} />}
      {state === "upright" && <Hint icon="sideways">Turn your phone sideways</Hint>}
      {state === "rebuilding" && <Hint>Bringing the 3D view back</Hint>}
      {state === "lost" && (
        <Hint action={<button className="main" autoFocus onClick={() => void s?.rebuild()}>Restart the view</button>}>
          The 3D view stopped. Your race is kept.
        </Hint>
      )}
    </div>
  );
}
