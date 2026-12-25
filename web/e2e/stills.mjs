// The picture shown before each 3D scene: node e2e/stills.mjs (dev server on 5183)
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const out = fileURLToPath(new URL("../public/stills/", import.meta.url));
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, colorScheme: "light", reducedMotion: "reduce" });
const ready = () => page.waitForFunction(() => globalThis.raceAhead?.state === "ready", undefined, { timeout: 60000 });
await page.goto("http://localhost:5183/?quality=3");
await ready();
const codes = await page.evaluate(async () => (await import("/src/engine/game.ts")).builtIn());
// Place, weather and time are the first six bits of a code.
const letters = "0123456789abcdefghjkmnpqrstvwxyz";
for (const [p, place] of ["coast", "forest", "mountain"].entries())
  for (const [w, weather] of ["clear", "rain", "fog", "snow"].entries())
    for (const [t, time] of ["day", "dusk", "night"].entries()) {
      const old = codes[p * 2 + 1];
      const bits = (p << 8) | (w << 6) | (t << 4) | (letters.indexOf(old[1].toLowerCase()) & 15);
      await page.goto(`http://localhost:5183/t/${letters[bits >> 5]}${letters[bits & 31]}${old.slice(2)}?quality=0`);
      await ready();
      const data = await page.evaluate(() => {
        const { scene } = globalThis.raceAhead;
        scene.draw(1, performance.now());
        const small = Object.assign(document.createElement("canvas"), { width: 1280, height: 720 });
        small.getContext("2d").drawImage(document.getElementById("view"), 0, 0, 1280, 720);
        return small.toDataURL("image/webp", 0.55);
      });
      writeFileSync(`${out}${place}-${weather}-${time}.webp`, Buffer.from(data.split(",")[1], "base64"));
    }
await browser.close();
