import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import type { Mood } from "./mood";

// The build puts a fingerprint in each name, so browsers can keep the files for a year.
const files = import.meta.glob<string>("../art/*.{webp,glb}", { eager: true, query: "?url", import: "default" });
const at = (name: string) => files["../art/" + name];

/** Opened away from the page's own work, unlike an ordinary image. */
async function picture(name: string, turned = true) {
  const bitmap = await createImageBitmap(await (await fetch(at(name + ".webp"))).blob(), { imageOrientation: turned ? "flipY" : "from-image", premultiplyAlpha: "none", colorSpaceConversion: "none" });
  const t = new THREE.Texture(bitmap);
  t.flipY = false;
  t.needsUpdate = true;
  return t;
}

/** Where the sun stands in each sky picture, as fractions across and down. */
const SUN = { clear: [0.5947, 0.2324], dusk: [0.6123, 0.4727], overcast: [0.4668, 0.3066] };

async function texture(name: string, color = true) {
  const t = await picture(name);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Opens a sky picture up to its real brightness (see scripts/assets.mjs). */
async function sky(name: Mood["sky"], tint: THREE.Color) {
  const picture = await createImageBitmap(await (await fetch(at(`sky-${name}.webp`))).blob());
  const { width, height } = picture;
  const g = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true })!;
  g.drawImage(picture, 0, 0);
  const from = g.getImageData(0, 0, width, height).data;
  const open = Array.from({ length: 256 }, (_, i) => ((i / 255) ** 2.2) / (1 - (i / 255) ** 2.2 + 1e-3));
  const colors = [tint.r, tint.g, tint.b];
  const half = Array.from({ length: 256 * 3 }, (_, i) => THREE.DataUtils.toHalfFloat(open[Math.floor(i / 3)] * colors[i % 3]));
  const data = new Uint16Array(from.length);
  // Pictures start at the top, textures at the bottom.
  // Below the horizon the picture repeats the sky. Dark ground there keeps the
  // undersides of things from glowing.
  const soil = Array.from({ length: 256 * 3 }, (_, i) => THREE.DataUtils.toHalfFloat(open[Math.floor(i / 3)] * colors[i % 3] * [0.13, 0.125, 0.1][i % 3]));
  const one = THREE.DataUtils.toHalfFloat(1);
  for (let y = 0; y < height; y++) for (let i = 0; i < width * 4; i++) {
    const v = from[y * width * 4 + i];
    data[(height - 1 - y) * width * 4 + i] = i % 4 === 3 ? one : y > height * 0.505 ? soil[v * 3 + (i % 4)] : half[v * 3 + (i % 4)];
  }
  const map = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  map.mapping = THREE.EquirectangularReflectionMapping;
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.wrapS = THREE.RepeatWrapping;
  map.needsUpdate = true;
  // Far land fades into the colour just above the horizon.
  const row = Math.floor(height * 0.475) * width * 4;
  const mean = [0, 1, 2].map((k) => colors[k] * Array.from({ length: width }, (_, i) => open[from[row + i * 4 + k]]).reduce((a, b) => a + b) / width);
  const [u, v] = SUN[name];
  const [around, up] = [(u - 0.5) * 2 * Math.PI, Math.max(0.16, (0.5 - v) * Math.PI)];
  return { map, horizon: new THREE.Color(...(mean as [number, number, number])), sun: new THREE.Vector3(Math.cos(around) * Math.cos(up), Math.sin(up), Math.sin(around) * Math.cos(up)) };
}

/** The sky that the driver sees: only the half above the horizon, still squeezed. */
async function viewOf(name: Mood["sky"]) {
  const t = await picture(`view-${name}`, false);
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

/** The shapes in a model file, as plain numbers at their real size. */
async function shapes(name: string) {
  const file = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(at(name + ".glb"));
  file.scene.updateMatrixWorld(true);
  const parts: Record<string, THREE.BufferGeometry> = {};
  file.scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const g = new THREE.BufferGeometry().setIndex(mesh.geometry.index);
    for (const [name, a] of Object.entries(mesh.geometry.attributes)) {
      const size = name === "uv" ? 2 : name.startsWith("_") ? 4 : 3;
      const out = new Float32Array(a.count * size);
      for (let i = 0; i < a.count; i++) for (let k = 0; k < size; k++) out[i * size + k] = a.getComponent(i, k);
      g.setAttribute(name.replace(/^_/, ""), new THREE.BufferAttribute(out, size));
    }
    parts[mesh.name] = g.applyMatrix4(mesh.matrixWorld);
  });
  return parts;
}

/** Soft random blobs that repeat without a seam. */
function noise() {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  for (let k = 0; k < 4; k++) {
    const sum = new Float32Array(size * size);
    for (let cells = 4 << (k > 1 ? 2 : 0), part = 0.5; cells <= 128; cells *= 2, part /= 2) {
      const grid = Float32Array.from({ length: cells * cells }, Math.random);
      // Each row and column falls between the same two cells every time.
      const step = size / cells;
      const ease = Float32Array.from({ length: size }, (_, i) => ((i % step) / step) ** 2 * (3 - 2 * ((i % step) / step)));
      for (let y = 0; y < size; y++) {
        const up = Math.floor(y / step) * cells;
        const down = (up + cells) % (cells * cells);
        for (let x = 0; x < size; x++) {
          const left = Math.floor(x / step);
          const right = (left + 1) % cells;
          const above = grid[up + left] + (grid[up + right] - grid[up + left]) * ease[x];
          const below = grid[down + left] + (grid[down + right] - grid[down + left]) * ease[x];
          sum[y * size + x] += part * (above + (below - above) * ease[y]);
        }
      }
    }
    for (let i = 0; i < sum.length; i++) data[i * 4 + k] = Math.max(0, Math.min(255, (sum[i] - 0.5) * 400 + 128));
  }
  const map = new THREE.DataTexture(data, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

async function loadAll(mood: Mood) {
  const names = ["asphalt", "grass", "forest", "rock"] as const;
  const [parts, plants, light, view, fir, firFar, leaf, leafFar, tuft, shrub, ...maps] = await Promise.all([
    shapes("car"), shapes("trees"), sky(mood.sky, new THREE.Color(mood.tint)), viewOf(mood.sky),
    ...["fir", "fir-far", "leaf", "leaf-far", "tuft", "shrub"].map((n) => texture(n)),
    ...names.flatMap((n) => [texture(n), texture(n + "-normal", false)]),
  ]);
  const ground = Object.fromEntries(names.map((n, i) => [n, { color: maps[i * 2], normal: maps[i * 2 + 1] }]));
  return { car: parts, plants, pictures: { fir, firFar, leaf, leafFar, tuft, shrub }, view, sky: light, noise: noise(), ground: ground as Record<(typeof names)[number], { color: THREE.Texture; normal: THREE.Texture }> };
}
export type Assets = Awaited<ReturnType<typeof loadAll>>;
export const loadAssets = loadAll;

/** A small picture drawn in code. */
export function drawn(width: number, height: number, paint: (g: CanvasRenderingContext2D) => void) {
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  paint(canvas.getContext("2d")!);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}
