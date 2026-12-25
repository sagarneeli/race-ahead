import type { Controls } from "../controls";
import type { Ghost } from "./ghost";
import init, { Game, lapInputs } from "./pkg/race_wasm";

export { trackPoints, dailyCode, builtIn, codeOf, readDescription } from "./pkg/race_wasm";
export const engineReady = () => init();

/** Numbers for each car in a view, in this order. */
export const PER_CAR = 12;
export const CAR = { x: 0, y: 1, z: 2, heading: 3, slope: 4, bank: 5, speed: 6, slide: 7, side: 8, at: 9, nitro: 10, boost: 11 };
export const LEVELS = ["easy", "medium", "hard", "adaptive"] as const;
export const PHASE = { countdown: 0, racing: 1, finished: 2 };
export const HAPPENED = { contact: 0, barrier: 1, split: 2, finish: 3, reset: 4 };

/** `laps` 0 is a time trial: one lap from a rolling start, alone or against a ghost. */
export type Setup = { code: string; car: number; laps: number; rivals: number; seed: number; ghost?: Ghost };

/** A recorded lap, driven again beside the race. */
class GhostRun {
  private game: Game;
  private inputs: Int32Array;
  private tick = 0;
  before: Float32Array;
  now: Float32Array;

  constructor(code: string, ghost: Ghost) {
    this.game = new Game(code, ghost.car, 0, 0, 0);
    this.inputs = lapInputs(ghost.lap);
    this.before = this.now = this.game.view();
  }
  step() {
    const i = this.tick++ * 4;
    const [steer = 0, gas = 0, brake = 0, flags = 0] = this.inputs.subarray(i, i + 4);
    this.game.step(steer, gas, brake, flags);
    this.before = this.now;
    this.now = this.game.view();
  }
  get clock() {
    return this.game.clock();
  }
  end() {
    this.game.free();
  }
}

/** A race, with the last two moments kept so that drawing can blend them. */
export class Race {
  private game: Game;
  before: Float32Array;
  now: Float32Array;
  readonly ghost: GhostRun | undefined;

  constructor(readonly setup: Setup) {
    this.game = new Game(setup.code, setup.car, setup.laps, setup.rivals, setup.seed);
    this.before = this.now = this.game.view();
    this.ghost = setup.ghost && new GhostRun(setup.code, setup.ghost);
  }

  step(c: Controls) {
    const flags = (c.drift ? 1 : 0) | (c.reset ? 2 : 0) | (c.nitro ? 4 : 0);
    this.game.step(Math.round(c.steer * 127), Math.round(c.gas * 255), Math.round(c.brake * 255), flags);
    this.before = this.now;
    this.now = this.game.view();
    this.ghost?.step();
  }

  get cars() {
    return this.now.length / PER_CAR;
  }
  get phase() {
    return this.game.phase();
  }
  get clock() {
    return this.game.clock();
  }
  get trial() {
    return this.setup.laps === 0;
  }
  /** Milliseconds on the clock at the end of each third of a lap. */
  splits() {
    return Array.from(this.game.splits(0));
  }
  /** The finished time trial, ready to send. */
  lap() {
    return this.game.lap();
  }
  /** How rivals changed: after which sector of the race, what, and if they got harder. */
  changes() {
    const flat = this.game.changes();
    return Array.from({ length: flat.length / 3 }, (_, i) => ({ after: flat[i * 3], what: flat[i * 3 + 1], harder: flat[i * 3 + 2] === 1 }));
  }
  /** The driving line: side and safe speed for each track point, in turn. */
  guide() {
    return this.game.guide();
  }
  events() {
    return Array.from(this.game.events(), (e) => ({ kind: e >> 8, car: e & 255 }));
  }
  place() {
    const at = (i: number) => this.now[i * PER_CAR + CAR.at];
    return 1 + Array.from({ length: this.cars - 1 }, (_, i) => at(i + 1)).filter((v) => v > at(0)).length;
  }
  end() {
    this.game.free();
    this.ghost?.end();
  }
}
