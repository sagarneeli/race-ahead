import { combine, NOTHING, type Source } from "../controls";
import { gamepad } from "../controls/gamepad";
import { brakingHelp, safeSpeed, steeringHelp, towardRoad } from "../controls/help";
import { keys } from "../controls/keys";
import type { Tilt } from "../controls/tilt";
import { Frames } from "../frames";
import type { Scene } from "../scene";
import { moodOf, readCode, type Time } from "../scene/mood";
import { drawsSlowly, Quality, QUALITY } from "../scene/quality";
import { readPoints } from "../scene/points";
import { buzz } from "../haptics";
import { Sound } from "../sound";
import { byTouch, options } from "../ui/options";
import { builtIn, CAR, HAPPENED, PER_CAR, PHASE, Race, type Setup, trackPoints } from "./game";
import { Loop } from "./loop";

export type State =
  | "loading"
  /** The car drives alone behind the menu. */
  | "ready"
  | "racing"
  | "paused"
  /** Paused because the phone is held upright. */
  | "upright"
  /** Counting down before the race goes on. */
  | "resuming"
  /** The 3D view is gone and is being made again. */
  | "rebuilding"
  | "lost"
  | "finished"
  | "no3d"
  | "failed";

const stillness = matchMedia("(prefers-reduced-motion: reduce)");
const UPRIGHT_FOR = 1000;
const phoneUpright = matchMedia("(pointer: coarse) and (orientation: portrait) and (max-width: 599px)");

function has3d() {
  const gl = document.createElement("canvas").getContext("webgl2");
  gl?.getExtension("WEBGL_lose_context")?.loseContext(); // browsers allow only a few at once
  return !!gl;
}

/** What the player asks for: a race, or a lap alone or against a ghost. */
export type Mode = Pick<Setup, "laps" | "rivals" | "ghost">;
/** Before a race the car drives alone behind the menu, already moving. */
const ON_SHOW: Mode = { laps: 0, rivals: 0 };

/** One track, and the races on it, with everything that can interrupt them. */
export class Session {
  run: Race;
  frames = new Frames();
  scene: Scene | undefined;
  quality: Quality | undefined;
  sound: Sound | undefined;
  state: State = "loading";
  /** Seconds left before the race goes on. */
  count = 0;
  private host!: HTMLElement;
  private guide: Float32Array;
  private points;
  private sources: Source[] = [];
  private lean: Tilt | undefined;
  private pressed = NOTHING;
  private ticks = 0;
  private stop = new AbortController();
  private timer = 0;
  private upright = 0;
  private started = false;
  /** Steering help or slower speed was on at some point, so the lap is not ranked. */
  eased = false;
  /** The 3D view was lost while nobody needed it. */
  private broken = false;
  private loaded = Promise.withResolvers<void>();

  constructor(readonly code: string, private car: number, private look: { level: number; hour?: Time }, private changed: () => void, private drawn: () => void) {
    this.run = new Race({ code, car, seed: 7, ...ON_SHOW });
    this.guide = this.run.guide();
    this.points = readPoints(trackPoints(code));
    const on = { signal: this.stop.signal };
    document.addEventListener("visibilitychange", () => document.hidden && this.pause(), on);
    addEventListener("blur", () => this.pause(), on);
    addEventListener("resize", () => {
      this.scene?.resize();
      // Resizing wipes the picture, and a paused race draws no new one.
      if (this.loop.paused) this.scene?.draw(1, performance.now());
    }, on);
    phoneUpright.addEventListener("change", () => this.turned(), on);
    addEventListener("keydown", (e) => {
      if ((e.code === "Escape" || e.code === "KeyP") && !e.repeat && (this.state === "racing" || this.state === "resuming")) {
        e.preventDefault();
        this.pause();
      }
      if (e.code === "KeyT" && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && this.state === "racing" && this.run.trial) this.again();
    }, on);
    const free = options.watch(() => this.choose());
    this.stop.signal.addEventListener("abort", free);
  }

  private go(state: State) {
    this.state = state;
    this.changed();
  }

  /** For browser tests and measurements. */
  get debug() {
    const s = this;
    return {
      get run() { return s.run; },
      get state() { return s.state; },
      get frames() { return s.frames; },
      step: () => s.loop.on.step(),
      get scene() { return s.scene; },
      get quality() { return s.quality; },
      sound: () => s.sound,
      get rate() { return s.loop.rate; },
      kit: { Race, builtIn, readCode, trackPoints },
    };
  }

  private get over() {
    return this.stop.signal.aborted;
  }

  async load(host: HTMLElement) {
    this.host = host;
    if (!has3d()) return this.go("no3d");
    try {
      await this.view();
    } catch (e) {
      console.error(e);
      if (!this.over) this.go("failed");
      return;
    }
    if (this.over) return;
    requestAnimationFrame(this.beat);
    this.go("ready");
    this.loaded.resolve();
  }

  /** Makes a new 3D view of the race as it stands. */
  private async view() {
    const old = this.scene;
    this.scene = undefined;
    old?.end();
    const canvas = Object.assign(document.createElement("canvas"), { id: "view" });
    this.host.replaceChildren(canvas);
    // The 3D code comes after the menu, which does not wait for it.
    const { Scene } = await import("../scene");
    const scene = await Scene.load(canvas, () => this.run, this.look.hour);
    if (this.over) return scene.end();
    this.scene = scene;
    scene.showing = !this.started;
    this.quality = new Quality(this.quality?.level ?? (drawsSlowly(scene.renderer.getContext() as WebGL2RenderingContext) ? QUALITY.length - 1 : this.look.level), (level) => scene.setQuality(level));
    this.choose();
    await scene.ready();
    if (scene.renderer.getContext().isContextLost()) throw new Error("the new 3D view was lost too");
    scene.draw(1, performance.now());
    canvas.addEventListener("webglcontextlost", () => {
      if (this.scene !== scene || this.over) return;
      if (this.state === "finished") this.broken = true;
      else void this.rebuild();
    });
  }

  /** Phones drop the 3D view when memory is short. */
  async rebuild() {
    const waiting = this.state === "paused";
    this.broken = false;
    this.hold();
    this.go("rebuilding");
    await new Promise((done) => setTimeout(done, 400));
    try {
      if (!has3d()) throw new Error("no 3D view");
      await this.view();
      if (this.over) return;
      if (!this.started) {
        this.loop.resume();
        this.go("ready");
      } else if (waiting || document.hidden) this.go("paused");
      else this.resume();
    } catch (e) {
      console.warn("The 3D view did not return", e);
      if (!this.over) this.go("lost");
    }
  }

  private choose() {
    if (this.scene) this.scene.lineOn = options.now.line;
    if (this.sound) this.sound.on = options.now.sound;
    this.loop.rate = this.started && options.now.slow ? 0.75 : 1;
  }

  private use(run: Race) {
    const old = this.run;
    this.run = run;
    this.guide = run.guide();
    this.scene?.use(run);
    old.end();
  }

  /** Puts this car on show, before a race. */
  show(car: number) {
    if (car === this.car || this.started) return;
    this.car = car;
    this.use(new Race({ code: this.code, car, seed: 7, ...ON_SHOW }));
  }

  /** Starts as soon as the 3D view is there. Call from a tap, or browsers keep the sound off. */
  async start(mode: Mode, sources: Source[]) {
    this.sources.forEach((s) => s.stop());
    this.sources = [keys(() => this.state === "racing" || this.state === "resuming", () => options.now.keys), gamepad(() => this.pause()), ...sources];
    await this.loaded.promise;
    if (!this.over) this.begin(mode);
  }

  /** Steers by tilting as well, or no longer. */
  tilt(lean: Tilt | undefined) {
    this.lean?.stop();
    this.lean = lean;
  }

  /** The same race from the beginning, at once. */
  again(mode: Mode = this.run.setup) {
    this.begin(mode);
  }

  private begin({ laps, rivals, ghost }: Mode) {
    clearTimeout(this.timer);
    this.sound?.end();
    try {
      this.sound = new Sound(moodOf(this.code).wet, options.now.sound);
    } catch (e) {
      this.sound = undefined;
      console.warn("No sound here", e);
    }
    // Small differences between the rivals are new each time.
    this.use(new Race({ code: this.code, car: this.car, laps, rivals, ghost, seed: Math.floor(Math.random() * 1e6) }));
    this.frames = new Frames();
    this.ticks = 0;
    this.eased = false;
    this.pressed = NOTHING;
    this.started = true;
    if (this.scene) this.scene.showing = false;
    // However the phone is held now is straight ahead.
    this.lean?.level();
    this.choose();
    this.loop.resume();
    this.go("racing");
    if (this.broken) void this.rebuild();
    this.turned();
  }

  /** Back to the car on show. */
  leave() {
    clearTimeout(this.timer);
    clearTimeout(this.upright);
    this.sources.forEach((s) => s.stop());
    this.sources = [];
    this.sound?.end();
    this.sound = undefined;
    this.started = false;
    this.choose();
    this.use(new Race({ code: this.code, car: this.car, seed: 7, ...ON_SHOW }));
    if (this.scene) this.scene.showing = true;
    if (this.broken) return void this.rebuild();
    this.loop.resume();
    this.go("ready");
  }

  /** Stops the clock and the sound where they are. */
  private hold() {
    clearTimeout(this.timer);
    this.loop.pause();
    this.frames.skip();
    this.sound?.hold(true);
    this.pressed = NOTHING;
  }

  pause(state: "paused" | "upright" = "paused") {
    if (this.state !== "racing" && this.state !== "resuming" && !(this.state === "upright" && state === "paused" && document.hidden)) return;
    this.hold();
    this.go(state);
  }

  /** Three seconds to get ready, then on from the same moment. */
  resume() {
    if (phoneUpright.matches) return this.go("upright");
    this.sound?.hold(false);
    this.count = 3;
    this.go("resuming");
    this.sound?.beep(440);
    const tick = () => {
      this.count--;
      this.sound?.beep(this.count ? 440 : 880, this.count ? 0.16 : 0.5);
      if (this.count) {
        this.changed();
        this.timer = window.setTimeout(tick, 1000);
      } else {
        this.lean?.level();
        this.loop.resume();
        this.go("racing");
      }
    };
    this.timer = window.setTimeout(tick, 1000);
  }

  /** A phone kept upright pauses the race. A brief turn does not. */
  private turned() {
    clearTimeout(this.upright);
    if (phoneUpright.matches) this.upright = window.setTimeout(() => this.pause("upright"), UPRIGHT_FOR);
    else if (this.state === "upright") this.resume();
  }

  private readonly loop = new Loop({
    step: () => {
      if (this.state === "ready") return this.parade();
      if (this.state !== "racing") return;
      const { run, sound } = this;
      const speed = run.now[CAR.speed];
      this.pressed = combine([...this.sources, ...(this.lean ? [this.lean] : [])].map((s) => s.read()));
      if (options.now.steer) this.pressed = steeringHelp(this.pressed, this.towardRoad());
      this.eased ||= options.now.steer || options.now.slow;
      if (options.now.help) this.pressed = brakingHelp(this.pressed, speed, safeSpeed(this.guide, run.now[CAR.at], speed));
      // Three short notes, then a high one to go.
      if (!run.trial && this.ticks % 40 === 0 && this.ticks <= 120) sound?.beep(this.ticks < 120 ? 440 : 880, this.ticks < 120 ? 0.16 : 0.5);
      this.ticks++;
      run.step(this.pressed);
      const shakes = byTouch && options.now.buzz;
      if (shakes && this.ticks % 7 === 0 && speed > 8 && this.offRoad()) buzz.curb();
      for (const e of run.events()) {
        if (e.car !== 0) continue;
        if (e.kind === HAPPENED.barrier || e.kind === HAPPENED.contact) {
          sound?.hit(Math.min(1, speed / 40));
          if (shakes) buzz.hit(speed / 40);
        }
        if (e.kind === HAPPENED.finish && shakes) buzz.finish();
        if (e.kind === HAPPENED.finish) [523, 659, 784].forEach((hz, i) => sound?.beep(hz, 0.45, i * 0.14));
      }
      if (run.phase === PHASE.finished) this.finish();
    },
    draw: (between, time) => {
      const begin = performance.now();
      const racing = this.state === "racing";
      if (this.state === "finished") return;
      this.scene?.draw(racing || this.state === "ready" ? between : 1, time);
      if (!racing) return;
      this.drawn();
      this.listen();
      this.frames.add(time, performance.now() - begin);
      this.quality?.watch(this.frames);
    },
    // Hidden pages are paused already, so this was only a long hitch.
    onGap: () => this.frames.skip(),
  });

  private beat = (time: number) => {
    if (this.over) return;
    this.loop.frame(time);
    requestAnimationFrame(this.beat);
  };

  /** Drives the car on show round the track, unless motion is unwelcome. */
  private parade() {
    if (stillness.matches) return;
    if (this.run.phase === PHASE.finished) this.use(new Race(this.run.setup));
    const speed = this.run.now[CAR.speed];
    const safe = Math.min(38, safeSpeed(this.guide, this.run.now[CAR.at], speed));
    this.run.step({ ...NOTHING, steer: this.towardRoad(), gas: speed < safe ? 0.8 : 0, brake: speed > safe + 2 ? 0.8 : 0 });
  }

  private towardRoad() {
    const n = this.run.now;
    return towardRoad({ x: n[CAR.x], z: n[CAR.z], heading: n[CAR.heading], at: n[CAR.at], speed: n[CAR.speed] }, this.points);
  }

  private offRoad() {
    const { run, points } = this;
    const at = Math.floor(run.now[CAR.at] / 2);
    const road = points[((at % points.length) + points.length) % points.length];
    return Math.abs(run.now[CAR.side]) > road.width / 2 + 0.5;
  }

  private listen() {
    const { run } = this;
    const place = (i: number) => {
      const c = run.now.subarray(i * PER_CAR);
      return { x: c[CAR.x], z: c[CAR.z], heading: c[CAR.heading], speed: c[CAR.speed], slide: c[CAR.slide] };
    };
    this.sound?.update({
      me: place(0),
      rivals: Array.from({ length: run.cars - 1 }, (_, i) => place(i + 1)),
      gas: this.pressed.gas,
      brake: this.pressed.brake,
      boost: run.now[CAR.boost] > 0,
      offRoad: this.offRoad(),
    });
  }

  private finish() {
    clearTimeout(this.upright);
    this.sound?.end();
    this.sound = undefined;
    this.go("finished");
  }

  /** Frees everything. The session cannot be used after this. */
  end() {
    if (this.over) return;
    this.stop.abort();
    clearTimeout(this.timer);
    clearTimeout(this.upright);
    this.loop.pause();
    this.sources.forEach((s) => s.stop());
    this.lean?.stop();
    this.sound?.end();
    this.scene?.end();
    this.run.end();
  }
}
