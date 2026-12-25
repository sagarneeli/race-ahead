import { CAR, PER_CAR, PHASE, type Race, trackPoints } from "../engine/game";
import { CAR_COLORS } from "../scene";
import { readPoints } from "../scene/road";
import { DIAL, gear, lapTime } from "./gauge";
import { trackMap } from "./map";

const get = (id: string) => document.getElementById(id)!;

/** Numbers and map over the race. It only touches the page when a value changes. */
export class Hud {
  private shown = new Map<string, string>();
  private map: ReturnType<typeof trackMap>;
  private length: number;
  private frame = 0;
  private lapFrom = 0;
  private lap = 1;
  private best: number | undefined;

  constructor(private race: Race) {
    const points = readPoints(trackPoints(race.setup.code));
    this.length = points.length * 2;
    get("hud").hidden = false;
    this.map = trackMap(get("map") as HTMLCanvasElement, points);
    this.put("rivals", `/${race.cars}`);
    get("best").textContent = "–:––.––";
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
    for (const id of ["tank", "nitro"]) {
      get(id).style.setProperty("--tank", tank.toFixed(3));
      if (get(id).dataset.state !== state) get(id).dataset.state = state;
    }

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
    this.put("time", lapTime(race.phase === PHASE.countdown ? 0 : race.clock - this.lapFrom));
    get("ready").hidden = race.phase !== PHASE.countdown;
    // The map does not need every frame.
    if (this.frame++ % 4 === 0) {
      this.map(Array.from({ length: race.cars }, (_, i) => ({ x: race.now[i * PER_CAR], z: race.now[i * PER_CAR + 2], color: CAR_COLORS[i], mine: i === 0 })));
    }
  }

  end() {
    get("hud").hidden = true;
  }
}
