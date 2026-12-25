import { type Ref, useEffect, useImperativeHandle, useRef, useState } from "react";
import { inApp } from "../app";
import { touch } from "../controls/touch";
import { tilt } from "../controls/tilt";
import type { Race as Run } from "../engine/game";
import { type Mode, Session, type State } from "../engine/session";
import { readCode, type Time } from "../scene/mood";
import { Hud, HudNumbers } from "./Hud";
import { byTouch, options } from "./options";
import { Pads } from "./Pads";
import { Hint, Pause } from "./Pause";

export type RaceHandle = {
  /** Call from a tap: sound, full screen and tilt all need one. */
  start(mode: Mode | Promise<Mode>): Promise<void>;
  /** From the beginning, at once. */
  again(mode?: Mode): void;
  /** Back to the car on show. */
  leave(): void;
  pause(): void;
};
type Props = {
  code: string;
  car: number;
  /** Effects to begin with, 0 being the fullest. */
  level?: number;
  /** Races at another time of day than the track's own. Only the light changes. */
  hour?: Time;
  onState?(state: State): void;
  onFinish(session: Session): void;
  onAgain(): void;
  onHome(): void;
  /** Whether this phone turned out not to give tilt readings. */
  onNoTilt?(missing: boolean): void;
  ref?: Ref<RaceHandle>;
};

const RUNNING: State[] = ["racing", "paused", "upright", "resuming", "rebuilding", "lost"];

/** The same view as a picture, shown until the 3D scene is ready (see e2e/stills.mjs). */
function stillOf(code: string, hour?: Time) {
  const { place, weather, time } = readCode(code);
  return `${import.meta.env.BASE_URL}stills/${place}-${weather}-${hour ?? time}.webp`;
}

/** The race itself: the road, the numbers over it, and what interrupts it. */
export function Race({ code, car, level = 0, hour, onState, onFinish, onAgain, onHome, onNoTilt, ref }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const steer = useRef<HTMLDivElement>(null);
  const session = useRef<Session>(null);
  const numbers = useRef<HudNumbers>(null);
  const [{ state, count, run }, show] = useState<{ state: State; count: number; run?: Run }>({ state: "loading", count: 0 });
  const running = RUNNING.includes(state);
  // The session outlives many renders, and must call the newest ones.
  const latest = useRef({ onState, onFinish, onNoTilt });
  latest.current = { onState, onFinish, onNoTilt };

  useEffect(() => {
    const s = new Session(code, car, { level, hour }, () => {
      show({ state: s.state, count: s.count, run: s.run });
      latest.current.onState?.(s.state);
      if (s.state === "finished") latest.current.onFinish(s);
    }, () => numbers.current?.race === s.run && numbers.current.draw());
    session.current = s;
    Object.assign(globalThis, { raceAhead: s.debug });
    void s.load(host.current!);
    return () => s.end();
    // The track never changes once it is loaded. Give another one a new key.
  }, []);

  useEffect(() => session.current!.show(car), [car]);

  useEffect(() => {
    if (running && run) numbers.current = new HudNumbers(run);
  }, [running, run]);

  // Steering by tilting never touches the screen, which would go dark.
  useEffect(() => {
    if (state !== "racing") return;
    const awake = navigator.wakeLock?.request("screen").catch(() => undefined);
    return () => void awake?.then((lock) => lock?.release());
  }, [state]);

  // iPhones allow tilt only straight after a tap. Turning the switch is one, and so is starting.
  const tilting = useRef(false);
  async function lean() {
    if (!byTouch || options.now.tilt === tilting.current) return;
    tilting.current = options.now.tilt;
    const s = session.current!;
    const source = options.now.tilt ? await tilt(() => options.now.tiltPower) : null;
    if (session.current !== s || !options.now.tilt) source?.stop();
    s.tilt((options.now.tilt && source) || undefined);
    if (source) latest.current.onNoTilt?.(false);
    else if (options.now.tilt) {
      // The switch goes back, and touch steering stays.
      options.set("tilt", false);
      latest.current.onNoTilt?.(true);
    }
    if (!source) tilting.current = false;
  }
  useEffect(() => options.watch(() => void lean()), []);

  useImperativeHandle(ref, () => ({
    async start(mode) {
      const s = session.current!;
      const sources = [];
      // It may fail while the taps below are still being answered.
      Promise.resolve(mode).catch(() => {});
      if (byTouch) {
        const get = (id: string) => document.getElementById(id)!;
        await lean();
        // The apps fill the screen and lie sideways by themselves.
        if (!inApp) await document.documentElement.requestFullscreen?.().catch(() => {});
        if (!inApp) await (screen.orientation as unknown as { lock?: (o: string) => Promise<void> })?.lock?.("landscape").catch(() => {});
        sources.push(touch(steer.current!, { brake: get("brake"), drift: get("drift"), reset: get("reset"), nitro: get("nitro") }));
      }
      await s.start(await mode, sources);
    },
    again: (mode) => session.current!.again(mode),
    pause: () => session.current!.pause(),
    leave() {
      session.current!.leave();
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    },
  }));

  const s = session.current;
  return (
    <div className={byTouch ? "touch" : undefined}>
      <div ref={host} />
      <img className="still" src={stillOf(code, hour)} alt="" data-gone={!["loading", "no3d", "failed"].includes(state)} />
      <div id="steer" ref={steer} />
      <Hud hidden={!running} trial={!!run?.trial} ghost={!!run?.ghost} note="Get ready" count={state === "resuming" ? count : 0} onPause={() => s?.pause()} />
      {byTouch && <Pads hidden={!running} />}
      {state === "paused" && <Pause onResume={() => s?.resume()} onAgain={onAgain} onHome={onHome} />}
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
