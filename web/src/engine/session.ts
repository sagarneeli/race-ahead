import { combine, NOTHING, type Source } from "../controls";
import { brakingHelp, safeSpeed } from "../controls/help";
import { keys } from "../controls/keys";
import { Frames } from "../frames";
import { Scene } from "../scene";
import { moodOf, type Time } from "../scene/mood";
import { Quality } from "../scene/quality";
import { readPoints } from "../scene/road";
import { Sound } from "../sound";
import { options } from "../ui/options";
import { CAR, HAPPENED, PER_CAR, PHASE, Race, type Setup, trackPoints } from "./game";
import { Loop } from "./loop";

export type State =
  | "loading"
  /** Standing on the grid, with the camera circling the car. */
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

const UPRIGHT_FOR = 1000;
const phoneUpright = matchMedia("(pointer: coarse) and (orientation: portrait) and (max-width: 599px)");

function has3d() {
  const gl = document.createElement("canvas").getContext("webgl2");
  gl?.getExtension("WEBGL_lose_context")?.loseContext(); // browsers allow only a few at once
  return !!gl;
}

/** One race from the grid to the finish, with everything that can interrupt it. */
export class Session {
  readonly run: Race;
  readonly frames = new Frames();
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
  private pressed = NOTHING;
  private ticks = 0;
  private stop = new AbortController();
  private timer = 0;
  private upright = 0;
  private started = false;

  constructor(setup: Setup, private look: { level: number; hour?: Time }, private changed: () => void, private drawn: () => void) {
    this.run = new Race(setup);
    this.guide = this.run.guide();
    this.points = readPoints(trackPoints(setup.code));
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
      run: s.run,
      frames: s.frames,
      get scene() { return s.scene; },
      get quality() { return s.quality; },
      sound: () => s.sound,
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
    if (this.state === "loading") this.go("ready");
  }

  /** Makes a new 3D view of the race as it stands. */
  private async view() {
    const old = this.scene;
    this.scene = undefined;
    old?.end();
    const canvas = Object.assign(document.createElement("canvas"), { id: "view" });
    this.host.replaceChildren(canvas);
    const scene = await Scene.load(canvas, this.run, this.look.hour);
    if (this.over) return scene.end();
    this.scene = scene;
    scene.showing = !this.started;
    this.quality = new Quality(this.quality?.level ?? this.look.level, (level) => scene.setQuality(level));
    this.choose();
    await scene.ready();
    if (scene.renderer.getContext().isContextLost()) throw new Error("the new 3D view was lost too");
    scene.draw(1, performance.now());
    canvas.addEventListener("webglcontextlost", () => {
      if (this.scene !== scene || this.over || this.state === "finished") return;
      void this.rebuild();
    });
  }

  /** Phones drop the 3D view when memory is short. */
  async rebuild() {
    const waiting = this.state === "paused";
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
  }

  /** Call from a tap, or browsers keep the sound off. */
  start(sources: Source[]) {
    try {
      this.sound = new Sound(moodOf(this.run.setup.code).wet, options.now.sound);
    } catch (e) {
      console.warn("No sound here", e);
    }
    this.sources = [keys(() => this.state === "racing" || this.state === "resuming"), ...sources];
    this.started = true;
    if (this.scene) this.scene.showing = false;
    this.go("racing");
    this.turned();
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
      if (this.state !== "racing") return;
      const { run, sound } = this;
      const speed = run.now[CAR.speed];
      this.pressed = combine(this.sources.map((s) => s.read()));
      if (options.now.help) this.pressed = brakingHelp(this.pressed, speed, safeSpeed(this.guide, run.now[CAR.at], speed));
      // Three short notes, then a high one to go.
      if (this.ticks % 60 === 0 && this.ticks <= 180) sound?.beep(this.ticks < 180 ? 440 : 880, this.ticks < 180 ? 0.16 : 0.5);
      this.ticks++;
      run.step(this.pressed);
      for (const e of run.events()) {
        if (e.car !== 0) continue;
        if (e.kind === HAPPENED.barrier || e.kind === HAPPENED.contact) sound?.hit(Math.min(1, speed / 40));
        if (e.kind === HAPPENED.finish) [523, 659, 784].forEach((hz, i) => sound?.beep(hz, 0.45, i * 0.14));
      }
      if (run.phase === PHASE.finished) this.finish();
    },
    draw: (between, time) => {
      const begin = performance.now();
      const racing = this.state === "racing";
      this.scene?.draw(racing ? between : 1, time);
      if (!racing) return;
      this.drawn();
      this.listen();
      this.frames.add(time, performance.now() - begin);
      this.quality?.watch(this.frames);
    },
    // Hidden pages are paused already, so this was only a long hitch.
    onGap: () => {
      this.frames.skip();
      this.loop.resume();
    },
  });

  private beat = (time: number) => {
    if (this.over || this.state === "finished") return;
    this.loop.frame(time);
    requestAnimationFrame(this.beat);
  };

  private listen() {
    const { run, points } = this;
    const place = (i: number) => {
      const c = run.now.subarray(i * PER_CAR);
      return { x: c[CAR.x], z: c[CAR.z], heading: c[CAR.heading], speed: c[CAR.speed], slide: c[CAR.slide] };
    };
    const at = Math.floor(run.now[CAR.at] / 2);
    const road = points[((at % points.length) + points.length) % points.length];
    this.sound?.update({
      me: place(0),
      rivals: Array.from({ length: run.cars - 1 }, (_, i) => place(i + 1)),
      gas: this.pressed.gas,
      brake: this.pressed.brake,
      boost: run.now[CAR.boost] > 0,
      offRoad: Math.abs(run.now[CAR.side]) > road.width / 2 + 0.5,
    });
  }

  private finish() {
    clearTimeout(this.upright);
    this.sources.forEach((s) => s.stop());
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
    this.sound?.end();
    this.scene?.end();
  }
}
