// Turns the plant models in .assets-src/models into the pictures and light
// meshes that the game loads: node scripts/plants.mjs
import { Document, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { meshopt } from "@gltf-transform/functions";
import { chromium } from "@playwright/test";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import * as THREE from "three";
import { createServer } from "vite";

const WEB = new URL("../", import.meta.url).pathname;
const FROM = new URL("../../.assets-src/models/", import.meta.url).pathname;
const TO = WEB + "public/assets/";
await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready]);

const server = await createServer({ root: WEB, configFile: false, server: { port: 5198, strictPort: true, fs: { allow: [WEB, FROM] } }, logLevel: "error" });
await server.listen();
const browser = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu"] });
const page = await browser.newPage();
page.on("pageerror", (e) => console.log("page:", e.message));
page.on("console", (m) => m.type() === "error" && console.log("page:", m.text().slice(0, 400)));
await page.goto("http://localhost:5198/scripts/plants.html");
await page.waitForFunction(() => globalThis.ready);
const url = (id) => `/@fs${FROM}${id}/${id}.gltf`;
const save = async (p, name) => {
  const { size } = await sharp(Buffer.from(p.data, "base64"), { raw: { width: p.width, height: p.height, channels: 4 } }).webp({ quality: 70, alphaQuality: 60, effort: 6, exact: true }).toFile(TO + name + ".webp");
  console.log(name, p.width + "x" + p.height, Math.round(size / 1000) + " kB");
};

const TREES = {
  fir: { url: url("fir_sapling_medium"), node: "medium_a", leaves: "fir_sapling_medium_twigs", bark: ["fir_sapling_medium_branches"], scale: 1.4, gain: [1.7, 1.75, 1.5], clumps: 50, across: 10, tile: 102, wood: 600 },
  leaf: { url: url("tree_small_02"), leaves: "tree_small_02_leaves", bark: ["tree_small_02_branches", "tree_small_02_trunk"], scale: 2.1, gain: [1.5, 1.35, 1.0], clumps: 50, across: 10, tile: 102, wood: 800 },
};
const out = new Document();
const buffer = out.createBuffer();
const scene = out.createScene();
const add = (name, index, attributes) => {
  const prim = out.createPrimitive().setIndices(out.createAccessor().setType("SCALAR").setArray(index).setBuffer(buffer));
  for (const [key, [type, array]] of Object.entries(attributes)) prim.setAttribute(key, out.createAccessor().setType(type).setArray(array).setBuffer(buffer));
  scene.addChild(out.createNode(name).setMesh(out.createMesh(name).addPrimitive(prim)));
};
const floats = (s, Type = Float32Array) => { const b = Buffer.from(s, "base64"); return new Type(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };

/** One light mesh from the trunk and its branches. */
function thin(parts, triangles) {
  const seen = new Map();
  const [position, color, index] = [[], [], []];
  for (const w of parts) {
    const [p, c, ix] = [floats(w.position), floats(w.color), floats(w.index, Uint32Array)];
    const to = Array.from({ length: p.length / 3 }, (_, i) => {
      const key = [0, 1, 2].map((k) => Math.round(p[i * 3 + k] * 2000)).join();
      if (!seen.has(key)) { seen.set(key, position.length / 3); position.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]); color.push(c[i * 3], c[i * 3 + 1], c[i * 3 + 2]); }
      return seen.get(key);
    });
    for (let i = 0; i < ix.length; i += 3) { const [a, b, d] = [to[ix[i]], to[ix[i + 1]], to[ix[i + 2]]]; if (a !== b && b !== d && a !== d) index.push(a, b, d); }
  }
  const [small] = MeshoptSimplifier.simplify(Uint32Array.from(index), Float32Array.from(position), 3, triangles * 3, 1, ["Prune"]);
  const used = [...new Set(small)];
  const to = new Map(used.map((v, i) => [v, i]));
  const pick = (from) => Float32Array.from(used.flatMap((v) => from.slice(v * 3, v * 3 + 3)));
  const g = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(pick(position), 3)).setIndex([...small].map((v) => to.get(v)));
  g.computeVertexNormals();
  console.log("wood", index.length / 3, "to", small.length / 3, "triangles");
  return { position: g.attributes.position.array, normal: g.attributes.normal.array, color: pick(color), index: Uint16Array.from(g.index.array) };
}

for (const [name, { wood, ...how }] of Object.entries(TREES)) {
  const t = await page.evaluate((h) => tree(h), how);
  await save(t.near, name);
  await save(t.far, name + "-far");
  add(name + "-cards", Uint16Array.from(t.cards.index), { POSITION: ["VEC3", Float32Array.from(t.cards.position)], NORMAL: ["VEC3", Float32Array.from(t.cards.normal)], TEXCOORD_0: ["VEC2", Float32Array.from(t.cards.uv)] });
  const w = thin(t.wood, wood);
  add(name + "-wood", w.index, { POSITION: ["VEC3", w.position], NORMAL: ["VEC3", w.normal], COLOR_0: ["VEC3", w.color] });
  console.log(name, "half width", t.wide.toFixed(2), "height", t.high.toFixed(2));
}
await out.transform(meshopt({ encoder: MeshoptEncoder, level: "high", quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 12 }));
await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder }).write(TO + "trees.glb", out);

await save(await page.evaluate((h) => small(h), {
  url: url("grass_medium_01"), gain: [1.5, 1.5, 1.2], width: 512, height: 256,
  views: [{ names: ["large_a", "large_b", "large_c", "mid_a", "mid_a", "mid_b", "tall_a", "tall_b", "tall_c"], count: 26, wide: 1, tall: 0.5, grow: 1.5, x: 1, y: 1, w: 510, h: 255 }],
}), "tuft");
await save(await page.evaluate((h) => small(h), {
  url: url("shrub_02"), gain: [1.4, 1.5, 1.1], width: 512, height: 256,
  views: [["a", "c"], ["b", "d"]].map((names, i) => ({ names: names.map((n) => "shrub_02_" + n), count: 5, wide: 2.4, tall: 2.4, grow: 1, x: i * 256 + 1, y: 1, w: 254, h: 255 })),
}), "shrub");
await browser.close();
await server.close();
