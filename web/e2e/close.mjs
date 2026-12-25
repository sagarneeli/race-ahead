// Close pictures of the player's car from several sides: node e2e/close.mjs <file> [query]
import { chromium } from "@playwright/test";
import sharp from "sharp";
const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu"] });
const page = await browser.newPage({ viewport: { width: 760, height: 460 } });
page.on("console", (m) => ["error"].includes(m.type()) && console.log(m.text().slice(0, 900)));
await page.goto("http://localhost:5183/?" + (process.argv[3] ?? ""));
await page.getByRole("button", { name: "Start race" }).waitFor({ timeout: 40000 });
await page.addStyleTag({ content: "#menu { visibility: hidden }" });
console.log(await page.evaluate(() => {
  const { scene } = globalThis.raceAhead; const out = {};
  scene.cars.group.children.forEach((m, k) => { m.geometry.computeBoundingBox(); const b = m.geometry.boundingBox; out[k] = [b.min, b.max].map((v) => v.toArray().map((x) => +x.toFixed(2)).join()).join(" to ") + " n=" + m.count; });
  const g = scene.cars.group.children[0].geometry; const [p, l] = [g.attributes.position, g.attributes.look]; const sum = {};
  for (let i = 0; i < p.count; i++) { const k = l.getW(i).toFixed(2); if (k === "0.00") continue; const key = k + (p.getX(i) > 0 ? "front" : "rear") + (p.getZ(i) > 0 ? "R" : "L"); const s = (sum[key] ??= [0, [9, 9, 9], [-9, -9, -9]]); s[0]++; [p.getX(i), p.getY(i), p.getZ(i)].forEach((v, a) => { s[1][a] = +Math.min(s[1][a], v).toFixed(2); s[2][a] = +Math.max(s[2][a], v).toFixed(2); }); }
  return JSON.stringify({ out, sum }, null, 1);
}));
const shots = [];
for (const [a, up, far] of [[0.6, 1.3, 5], [Math.PI - 0.6, 1.3, 5], [Math.PI, 1.7, 5], [Math.PI / 2, 0.9, 5]]) {
  await page.evaluate((view) => {
    const { scene, run } = globalThis.raceAhead; const cam = scene.camera;
    if (!globalThis.closeView) { const draw = scene.renderer.render.bind(scene.renderer); scene.renderer.render = (s, c) => { if (c === cam) { const [a, up, far] = globalThis.closeView; const [x, y, z, h] = run.now; cam.position.set(x + Math.cos(h + a) * far, y + up, z + Math.sin(h + a) * far); cam.fov = 45; cam.lookAt(x, y + 0.55, z); cam.updateProjectionMatrix(); cam.updateMatrixWorld(); } draw(s, c); }; }
    globalThis.closeView = view;
  }, [a, up, far]);
  await page.waitForTimeout(350);
  shots.push(await page.screenshot());
}
await sharp({ create: { width: 1520, height: 920, channels: 3, background: "#000" } }).composite(shots.map((input, i) => ({ input, left: (i % 2) * 760, top: Math.floor(i / 2) * 460 }))).png().toFile(process.argv[2]);
await browser.close();
