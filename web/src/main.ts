import "@fontsource-variable/saira/wdth.css";
import { combine, NOTHING, type Source } from "./controls";
import { brakingHelp, safeSpeed } from "./controls/help";
import { keys } from "./controls/keys";
import { tilt } from "./controls/tilt";
import { touch } from "./controls/touch";
import { builtIn, CAR, engineReady, HAPPENED, PER_CAR, PHASE, Race, trackPoints } from "./engine/game";
import { Loop } from "./engine/loop";
import { Frames } from "./frames";
import { Scene } from "./scene";
import { moodOf, readCode } from "./scene/mood";
import { Quality, QUALITY } from "./scene/quality";
import { readPoints } from "./scene/road";
import { Sound } from "./sound";
import { lapTime } from "./ui/gauge";
import { Hud } from "./ui/hud";
import { trackMap } from "./ui/map";
import { options } from "./ui/options";
import "./ui/style.css";

const get = (id: string) => document.getElementById(id)!;
const query = new URLSearchParams(location.search);
const canvas = get("view") as HTMLCanvasElement;
const start = get("start") as HTMLButtonElement;
const byTouch = matchMedia("(pointer: coarse)").matches;

const ICONS = {"keys":"<rect x=\"9\" y=\"4\" width=\"6\" height=\"6\" rx=\"1\"/><rect x=\"2\" y=\"13\" width=\"6\" height=\"6\" rx=\"1\"/><rect x=\"9\" y=\"13\" width=\"6\" height=\"6\" rx=\"1\"/><rect x=\"16\" y=\"13\" width=\"6\" height=\"6\" rx=\"1\"/>","touch":"<path d=\"M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4\"/>","tilt":"<rect x=\"3\" y=\"7\" width=\"18\" height=\"10\" rx=\"2\" transform=\"rotate(-18 12 12)\"/>"};
const ways = byTouch ? (["touch", "tilt"] as const) : (["keys"] as const);
const NAMES = { keys: "Arrow keys or WASD", touch: "Drag to steer", tilt: "Tilt to steer" };
get("ways").insertAdjacentHTML("beforeend", ways.map((w, i) => `<label><input type="radio" name="way" value="${w}" ${i ? "" : "checked"} /><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[w]}</svg>${NAMES[w]}</label>`).join(""));

async function open() {
  await Promise.all([engineReady(), document.fonts.load("800 40px 'Saira Variable'").catch(() => {})]);
  const tracks = builtIn();
  const pick = Math.min(2, Math.max(0, Number(query.get("track") ?? 1))) * 2;
  const code = query.get("code") ?? tracks[pick + 1];
  const points = readPoints(trackPoints(code));
  const { weather, time } = readCode(code);
  get("track").textContent = query.has("code") ? "Your track" : tracks[pick];
  get("about").textContent = `${((points.length * 2) / 1000).toFixed(1)} km, 3 laps, 6 cars. ${{ clear: "Clear", rain: "Rain", fog: "Fog", snow: "Snow" }[weather]} at ${{ day: "midday", dusk: "dusk", night: "night" }[time]}.`;
  trackMap(get("preview") as HTMLCanvasElement, points, 6);

  const run = new Race({ code, car: 0, laps: 3, rivals: 3, seed: 7 });
  const scene = await Scene.load(canvas, run);
  const frames = new Frames();
  const quality = new Quality(Number(query.get("quality") ?? 0), (level) => scene.setQuality(level));
  await scene.ready();
  addEventListener("resize", () => scene.resize());

  let sound: Sound | undefined;
  const chosen = options([get("options"), get("switches")], (o) => {
    scene.lineOn = o.line;
    if (sound) sound.on = o.sound;
  });
  scene.lineOn = chosen.line;
  const guide = run.guide();
  let pressed = NOTHING;
  let ticks = 0;
  const place = (i: number) => {
    const c = run.now.subarray(i * PER_CAR);
    return { x: c[CAR.x], z: c[CAR.z], heading: c[CAR.heading], speed: c[CAR.speed], slide: c[CAR.slide] };
  };
  const listen = () => {
    const at = Math.floor(run.now[CAR.at] / 2);
    const road = points[((at % points.length) + points.length) % points.length];
    const rivals = Array.from({ length: run.cars - 1 }, (_, i) => place(i + 1));
    sound?.update({ me: place(0), rivals, gas: pressed.gas, brake: pressed.brake, boost: run.now[CAR.boost] > 0, offRoad: Math.abs(run.now[CAR.side]) > road.width / 2 + 0.5 });
  };

  let hud: Hud | undefined;
  let sources: Source[] = [];
  let ended = false;
  const loop = new Loop({
    step() {
      if (!hud) return;
      pressed = combine(sources.map((s) => s.read()));
      const speed = run.now[CAR.speed];
      if (chosen.help) pressed = brakingHelp(pressed, speed, safeSpeed(guide, run.now[CAR.at], speed));
      // Three short notes, then a high one to go.
      if (ticks % 60 === 0 && ticks <= 180) sound?.beep(ticks < 180 ? 440 : 880, ticks < 180 ? 0.16 : 0.5);
      ticks++;
      run.step(pressed);
      for (const e of run.events()) {
        if (e.car !== 0) continue;
        if (e.kind === HAPPENED.barrier || e.kind === HAPPENED.contact) sound?.hit(Math.min(1, speed / 40));
        if (e.kind === HAPPENED.finish) [523, 659, 784].forEach((hz, i) => sound?.beep(hz, 0.45, i * 0.14));
      }
      if (run.phase === PHASE.finished && !ended) finish();
    },
    draw(between, time) {
      const begin = performance.now();
      scene.draw(hud ? between : 1, time);
      if (!hud || ended) return;
      hud.draw();
      listen();
      frames.add(time, performance.now() - begin);
      quality.watch(frames);
    },
    onGap() {
      frames.skip();
      loop.resume();
    },
  });
  const beat = (time: number) => {
    loop.frame(time);
    if (!ended) requestAnimationFrame(beat);
  };
  requestAnimationFrame(beat);
  start.disabled = false;
  start.textContent = "Start race";

  start.addEventListener("click", async () => {
    start.disabled = true;
    try {
      sound = new Sound(moodOf(code).wet, chosen.sound);
    } catch (e) {
      console.warn("No sound here", e);
    }
    const way = document.querySelector<HTMLInputElement>("[name=way]:checked")!.value;
    sources = [keys()];
    if (byTouch) {
      sources.push(touch(get("steer"), { brake: get("brake"), drift: get("drift"), reset: get("reset"), nitro: get("nitro") }));
      // Ask for tilt first: iPhones only allow it straight after a tap.
      const t = way === "tilt" ? await tilt(() => 1) : null;
      if (t) sources.push(t);
      await document.documentElement.requestFullscreen?.().catch(() => {});
      await (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.("landscape").catch(() => {});
      get("pads").hidden = false;
      document.body.classList.add("touch");
      if (way === "tilt" && !t) get("ready").textContent = "No tilt here: drag to steer";
    }
    get("menu").hidden = true;
    scene.showing = false;
    hud = new Hud(run);
  });
  get("again").addEventListener("click", () => location.reload());

  function finish() {
    ended = true;
    const r = frames.report(quality.level);
    const info = scene.renderer.info.render;
    get("result-title").textContent = run.place() === 1 ? "You won" : `You finished ${["", "first", "second", "third", "fourth", "fifth", "sixth"][run.place()]}`;
    const rows: [string, string][] = [
      ["Race time", lapTime(run.clock)],
      ["Late pictures (goal under 1%)", `${(r.late * 100).toFixed(2)}%`],
      ["Work per picture, p95 (goal 12 ms)", `${r.workP95.toFixed(1)} ms`],
      ["Effects level", `${QUALITY.length - r.quality} of ${QUALITY.length}`],
      ["Screen", `${innerWidth}×${innerHeight} at ${devicePixelRatio.toFixed(2)}`],
      ["Drawing", `${Math.round(info.triangles / 1000)}k triangles, ${info.calls} calls`],
    ];
    get("numbers").replaceChildren(...rows.flatMap(([k, v]) => [Object.assign(document.createElement("dt"), { textContent: k }), Object.assign(document.createElement("dd"), { textContent: v })]));
    get("result").hidden = false;
    get("pads").hidden = true;
    hud?.end();
    sound?.end();
    sources.forEach((s) => s.stop());
  }
  Object.assign(globalThis, { roughRace: { run, scene, frames, quality, sound: () => sound } });
}

open().catch((e: unknown) => {
  console.error(e);
  start.textContent = "Could not load";
  get("note").textContent = "The race did not load. Check your connection, then reload the page.";
});
