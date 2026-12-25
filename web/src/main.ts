import { combine, type Source } from "./controls";
import { keys } from "./controls/keys";
import { tilt } from "./controls/tilt";
import { touch } from "./controls/touch";
import { builtIn, engineReady, PHASE, Race } from "./engine/game";
import { Loop } from "./engine/loop";
import { Frames } from "./frames";
import { Scene } from "./scene";
import { Quality, QUALITY } from "./scene/quality";
import "./rough.css";

const get = (id: string) => document.getElementById(id)!;
const [canvas, hud, card, note, pads] = [get("view") as HTMLCanvasElement, get("hud"), get("card"), get("note"), get("pads")];
const lowest = new URLSearchParams(location.search).get("quality");
pads.hidden = true;

async function race(way: string) {
  const sources: Source[] = [keys()];
  if (matchMedia("(pointer: coarse)").matches) {
    sources.push(touch(get("steer"), { brake: get("brake"), drift: get("drift"), reset: get("reset") }));
    pads.hidden = false;
    await document.documentElement.requestFullscreen?.().catch(() => {});
    await (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.("landscape").catch(() => {});
  }
  if (way === "tilt") {
    const t = await tilt(() => 1);
    if (t) sources.push(t);
    else note.textContent = "This device gave no tilt readings, so touch steering is on.";
  }
  await engineReady();
  card.hidden = true;

  const code = builtIn()[3]; // Pine Switchbacks, in the rain
  const run = new Race({ code, car: 0, laps: 3, rivals: 1, seed: 7 });
  const scene = new Scene(canvas, run);
  const frames = new Frames();
  const quality = new Quality(Number(lowest ?? 0), (level) => scene.setQuality(level));
  let ended = false;
  const loop = new Loop({
    step() {
      run.step(combine(sources.map((s) => s.read())));
      if (run.phase === PHASE.finished && !ended) finish();
    },
    draw(between, time) {
      const start = performance.now();
      scene.draw(between, time);
      const t = run.clock / 1000;
      const speed = Math.round(run.now[6] * 3.6);
      hud.textContent = run.phase === PHASE.countdown ? "Get ready" : `P${run.place()}/6   ${t.toFixed(1)} s   ${speed} km/h`;
      frames.add(time, performance.now() - start);
      quality.watch(frames);
    },
    onGap() {
      frames.skip();
      loop.resume();
    },
  });
  const beat = (time: number) => {
    if (ended) return;
    loop.frame(time);
    requestAnimationFrame(beat);
  };
  addEventListener("resize", () => scene.resize());
  requestAnimationFrame(beat);

  function finish() {
    ended = true;
    const r = frames.report(quality.level);
    const info = scene.renderer.info.render;
    note.textContent = [
      `Finished P${run.place()} in ${(run.clock / 1000).toFixed(1)} s, steering by ${way}.`,
      `Late pictures: ${(r.late * 100).toFixed(2)}% (goal under 1%)`,
      `Work per picture, p95: ${r.workP95.toFixed(1)} ms (goal 12 ms or less)`,
      `Measured for ${r.seconds.toFixed(0)} s. Effects level ${QUALITY.length - r.quality} of ${QUALITY.length}. ${innerWidth}x${innerHeight} at ${devicePixelRatio}. ${info.triangles} triangles in ${info.calls} calls.`,
    ].join("\n");
    card.hidden = false;
    pads.hidden = true;
    hud.textContent = "";
    sources.forEach((s) => s.stop());
  }
  Object.assign(globalThis, { roughRace: { run, scene, frames, quality } });
}

document.querySelectorAll<HTMLButtonElement>("[data-start]").forEach((b) => b.addEventListener("click", () => race(b.dataset.start!)));
