// Checks the rail, the switches and the sound in a real browser: node e2e/help.mjs <folder>
import { chromium } from "@playwright/test";
const out = process.argv[2];
const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu", "--autoplay-policy=user-gesture-required"] });
let failed = 0;
const check = (name, ok, seen) => { console.log(ok ? "ok  " : "FAIL", name, seen ?? ""); if (!ok) failed++; };
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await context.newPage();
page.on("pageerror", (e) => check("no errors", false, e.message));
page.on("console", (m) => m.type() === "error" && check("no errors", false, m.text().slice(0, 300)));

/** Average loudness over a moment, and the pitch of the strongest low note. */
const listen = () => page.evaluate(async () => {
  const s = globalThis.raceAhead.sound();
  const ear = (globalThis.ear ??= s.out.connect(new AnalyserNode(s.ctx, { fftSize: 32768 })));
  await new Promise((r) => setTimeout(r, 750));
  const wave = new Float32Array(ear.fftSize);
  ear.getFloatTimeDomainData(wave);
  const bins = new Float32Array(ear.frequencyBinCount);
  ear.getFloatFrequencyData(bins);
  const hz = s.ctx.sampleRate / ear.fftSize;
  let best = 0;
  for (let i = Math.ceil(50 / hz); i < 520 / hz; i++) if (bins[i] > bins[best] || !best) best = i;
  return { rms: Math.hypot(...Array.from({ length: 64 }, (_, k) => Math.hypot(...wave.subarray(k * 512, k * 512 + 512)))) / Math.sqrt(wave.length), peak: wave.reduce((a, v) => Math.max(a, Math.abs(v)), 0), note: best * hz, turns: s.engines[0].tone.frequency.value };
});
const open = async (query) => {
  await page.goto("http://localhost:5183/?" + query);
  await page.getByRole("button", { name: "Race now" }).waitFor({ timeout: 40000 });
};
const now = (k) => page.evaluate((k) => globalThis.raceAhead.run.now[k], k);

await open("track=1");
check("silent before a tap", (await page.evaluate(() => globalThis.raceAhead.sound())) === undefined);
await page.getByRole("button", { name: "Race now" }).click();
await page.waitForTimeout(3600);
const idle = await listen();
await page.keyboard.down("ArrowUp");
await page.waitForTimeout(3300);
const fast = await listen();
check("engine is heard", idle.rms > 0.01 && fast.rms > 0.03 && fast.turns > idle.turns * 1.3, JSON.stringify({ idle, fast }));
check("sound does not clip much", fast.peak < 1.6, fast.peak);
await page.keyboard.press("m");
await page.waitForTimeout(400);
const mute = await listen();
check("M turns sound off", mute.rms < 0.0005, mute.rms);
await page.keyboard.press("m");
await page.keyboard.down("ArrowLeft");
await page.waitForTimeout(2500);
await page.screenshot({ path: out + "/rail-hit.png" });
check("pressed against the rail", (await now(8)) < -5, await now(8));
await page.keyboard.up("ArrowUp");
await page.waitForTimeout(3000);
await page.screenshot({ path: out + "/rail-rest.png" });
await page.keyboard.up("ArrowLeft");

const line = page.locator(".switches.round").getByRole("checkbox", { name: "Driving line" });
check("line starts on", await line.isChecked());
await line.click({ force: true });
check("a tap turns the line off", !(await page.evaluate(() => globalThis.raceAhead.scene.lineOn)));
await open("track=1");
await page.getByRole("button", { name: "Controls" }).click();
const menu = page.locator(".menu dialog .switches");
check("the choice is kept", !(await menu.getByRole("checkbox", { name: "Driving line" }).isChecked()) && (await menu.getByRole("checkbox", { name: "Sound" }).isChecked()));
await page.screenshot({ path: out + "/menu.png" });
await menu.getByRole("checkbox", { name: "Driving line" }).click({ force: true });

for (const track of [0, 1, 2]) {
  await open("track=" + track);
  await page.getByRole("button", { name: "Race now" }).click();
  const { autopilot } = await import("./autopilot.ts");
  await autopilot(page);
  await page.waitForTimeout(7000);
  await page.screenshot({ path: out + "/line-" + track + "-a.png" });
  await page.waitForTimeout(3500);
  await page.screenshot({ path: out + "/line-" + track + "-b.png" });
}
await browser.close();
process.exit(failed ? 1 : 0);
