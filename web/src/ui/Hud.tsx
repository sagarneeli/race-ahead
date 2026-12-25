import { CAR, PER_CAR, PHASE, type Race, trackPoints } from "../engine/game";
import { keyName } from "./Settings";
import { bestOn } from "../engine/ghost";
import { carColors } from "../scene/colors";
import { readPoints } from "../scene/points";
import { DIAL, gear, lapTime } from "./gauge";
import { Icon } from "./icons";
import { trackMap } from "./map";
import { options, Switches } from "./options";

const get = (id: string) => document.getElementById(id)!;

/** Numbers and map over the race. It only touches the page when a value changes. */
export class HudNumbers {
  private shown = new Map<string, string>();
  private map: ReturnType<typeof trackMap>;
  private length: number;
  private frame = 0;
  private lapFrom = 0;
  private lap = 1;
  private best: number | undefined;
  private colors: string[];

  constructor(readonly race: Race) {
    this.colors = carColors(race.setup.car);
    const points = readPoints(trackPoints(race.setup.code));
    this.length = points.length * 2;
    this.map = trackMap(get("map") as HTMLCanvasElement, points);
    this.put("rivals", `/${race.cars}`);
    const best = race.trial ? bestOn(race.setup.code)?.ms : undefined;
    this.put("best", best ? lapTime(best) : "–:––.––");
    this.put("gap", "–");
  }

  private put(id: string, text: string) {
    if (this.shown.get(id) === text) return;
    this.shown.set(id, text);
    get(id).textContent = text;
  }

  draw() {
    const { race } = this;
    const speed = Math.max(0, race.now[CAR.speed] * 3.6);
    const g = gear(speed);
    this.put("speed", String(Math.round(speed)));
    this.put("gear", String(g.gear));
    get("dial").style.strokeDashoffset = String(100 - Math.min(1, speed / DIAL) * 100);
    get("revs").style.transform = `scaleX(${g.revs.toFixed(3)})`;
    get("revs").classList.toggle("high", g.revs > 0.92);

    const tank = race.now[CAR.nitro];
    const boost = race.now[CAR.boost] > 0;
    // Below this the engine does not light it again.
    const state = boost ? "burning" : tank < 0.15 ? "low" : "";
    // The bar, and the button that only touch screens have.
    for (const id of ["tank", "nitro"]) {
      const el = document.getElementById(id);
      el?.style.setProperty("--tank", tank.toFixed(3));
      if (el && el.dataset.state !== state) el.dataset.state = state;
    }

    this.put("time", lapTime(race.phase === PHASE.countdown ? 0 : race.clock - this.lapFrom));
    get("ready").hidden = race.phase !== PHASE.countdown;
    // The map does not need every frame.
    if (this.frame++ % 4 === 0) {
      const dots = Array.from({ length: race.cars }, (_, i) => ({ x: race.now[i * PER_CAR], z: race.now[i * PER_CAR + 2], color: this.colors[i], mine: i === 0 }));
      if (race.ghost) dots.push({ x: race.ghost.now[0], z: race.ghost.now[2], color: "#8fd0ff", mine: false });
      this.map(dots);
    }
    if (race.trial) return this.gap();
    this.put("place", String(race.place()));
    const lap = Math.max(1, Math.min(race.setup.laps, Math.floor(race.now[CAR.at] / this.length) + 1));
    if (lap > this.lap) {
      const took = race.clock - this.lapFrom;
      this.best = Math.min(this.best ?? Infinity, took);
      this.lapFrom = race.clock;
      this.lap = lap;
      this.put("best", lapTime(this.best));
    }
    this.put("lap", `${lap}/${race.setup.laps}`);
  }

  /** Seconds behind the ghost, at the end of each sector. */
  private gap() {
    const { ghost } = this.race.setup;
    const ends = ghost && this.frame % 4 === 1 ? this.race.splits() : [];
    if (!ghost || !ends.length) return;
    const theirs = ghost.sectors.slice(0, ends.length).reduce((a, b) => a + b, 0);
    const off = (ends[ends.length - 1] - theirs) / 1000;
    this.put("gap", `${off < 0 ? "−" : "+"}${Math.abs(off).toFixed(2)}`);
  }
}

type Props = { hidden: boolean; trial: boolean; ghost: boolean; note: string; count: number; onPause(): void };

export const Hud = ({ hidden, trial, ghost, note, count, onPause }: Props) => (
  <div id="hud" className="on-road" hidden={hidden}>
    <p className="gap plate" hidden={!ghost}><span>Ghost</span> <b id="gap">–</b></p>
    <div className="standing plate" hidden={trial}>
      <p className="place"><b id="place">6</b><span id="rivals">/6</span></p>
      <p className="lap"><span>Lap</span> <b id="lap">1/3</b></p>
    </div>
    <dl className="times plate">
      <div><dt>Lap time</dt><dd id="time">0:00.00</dd></div>
      <div><dt>Best</dt><dd id="best">–:––.––</dd></div>
    </dl>
    <canvas id="map" aria-hidden="true" />
    <div className="nitro plate" id="tank"><span>Nitro <kbd>{keyName(options.now.keys.nitro[0])}</kbd></span><i><i /></i></div>
    <div className="corner">
      <Switches round />
      <button id="pause" aria-label="Pause" onClick={onPause}><Icon name="pause" /></button>
    </div>
    <div className="gauge">
      <svg viewBox="0 0 200 200" aria-hidden="true">
        <circle className="track" cx="100" cy="100" r="88" pathLength="133.33" />
        <circle id="dial" cx="100" cy="100" r="88" pathLength="133.33" />
      </svg>
      <p><b id="speed">0</b><span>km/h</span></p>
      <div className="gear"><b id="gear">1</b><i><i id="revs" /></i></div>
    </div>
    <p id="ready" className="plate">{note}</p>
    {count > 0 && <p id="count" className="plate" role="status">{count}</p>}
  </div>
);
