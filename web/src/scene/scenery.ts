import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Assets } from "./assets";
import type { Mood, Place } from "./mood";
import type { RoadPoint } from "./points";
import { beside } from "./road";

/** The same numbers every time for one track. */
export function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HILLS = { coast: 0.75, forest: 1.5, mountain: 4.2 };

/** Land around the road: level with it nearby, hills further off. */
export function land(points: RoadPoint[], place: Place, material: THREE.Material, seed: number) {
  const EDGE = 420;
  const xs = points.map((p) => p.x);
  const zs = points.map((p) => p.z);
  const [x0, x1, z0, z1] = [Math.min(...xs) - EDGE, Math.max(...xs) + EDGE, Math.min(...zs) - EDGE, Math.max(...zs) + EDGE];
  const cells = 150;
  const sparse = points.filter((_, i) => i % 3 === 0);
  const turn = random(seed)() * 6;
  const sea = Math.min(...points.map((p) => p.y)) - 5;
  const height = (x: number, z: number) => {
    let near = Infinity;
    let total = 0;
    let sum = 0;
    let lowest = Infinity;
    for (const p of sparse) {
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      near = Math.min(near, d);
      const w = 1 / (d * d + 1);
      total += w;
      sum += w * p.y;
      if (d < 26 * 26) lowest = Math.min(lowest, p.y);
    }
    const away = Math.sqrt(near) - points[0].width / 2;
    const hills = 10 + 9 * Math.sin(x / 61 + turn) + 8 * Math.cos(z / 47 - turn) + 5 * Math.sin((x + z) / 29) + 2 * Math.sin(x / 13 + z / 17);
    const far = Math.min(1, Math.max(0, (away - 12) / 110));
    const base = Math.min(sum / total, lowest) - 2.2 + Math.min(1, Math.max(0, (away - 9) / 12)) * 1.4;
    // On the coast, one side of the land runs down into the sea.
    const shore = place === "coast" ? Math.max(0, Math.sin(turn) * (x - (x0 + x1) / 2) + Math.cos(turn) * (z - (z0 + z1) / 2) + 40) * 0.22 : 0;
    return { y: base + far * far * (hills * HILLS[place] + away * 0.05 * HILLS[place]) - far * shore, away };
  };
  const geometry = new THREE.PlaneGeometry(x1 - x0, z1 - z0, cells, cells);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
  const position = geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < position.count; i++) position.setY(i, height(position.getX(i), position.getZ(i)).y);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return { mesh, height, sea, bounds: { x0, x1, z0, z1 } };
}

/** Hills on the horizon, all the way round. */
export function horizon(place: Place, bounds: { x0: number; x1: number; z0: number; z1: number }, color: THREE.Color, seed: number) {
  const r = random(seed + 9);
  const waves = Array.from({ length: 7 }, (_, k) => ({ n: 3 + k * k * 2, size: 1 / (1 + k * 0.9), at: r() * 6.3 }));
  const tall = { coast: 45, forest: 90, mountain: 260 }[place];
  const position: number[] = [];
  const index: number[] = [];
  const parts = 220;
  for (const ring of [0, 1]) {
    const far = (ring ? 1500 : 1050) + Math.max(bounds.x1 - bounds.x0, bounds.z1 - bounds.z0) * 0.1;
    const base = position.length / 3;
    for (let i = 0; i <= parts; i++) {
      const a = (i / parts) * Math.PI * 2;
      const up = waves.reduce((sum, w) => sum + w.size * (0.5 + 0.5 * Math.sin(a * w.n + w.at + ring * 2)), 0) / 2.6;
      const [x, z] = [(bounds.x0 + bounds.x1) / 2 + Math.cos(a) * far, (bounds.z0 + bounds.z1) / 2 + Math.sin(a) * far];
      position.push(x, -80, z, x, tall * up * (ring ? 1.7 : 1), z);
      if (i < parts) index.push(base + i * 2, base + i * 2 + 1, base + i * 2 + 2, base + i * 2 + 1, base + i * 2 + 3, base + i * 2 + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, fog: true }));
}

/** Leaves are lit the same from both sides, or half of them would be black.
 *  Snow lies where a leaf is bright. */
function leafy(m: THREE.MeshLambertMaterial, snow: number, vertex = (s: string) => s) {
  m.onBeforeCompile = (s) => {
    s.uniforms.snow = { value: snow };
    s.vertexShader = vertex(s.vertexShader);
    s.fragmentShader = "uniform float snow;\n" + s.fragmentShader
      .replace("#include <map_fragment>", `#include <map_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75, 0.79, 0.86), snow * smoothstep(0.03, 0.13, diffuseColor.g) * 0.75);`)
      .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\n normal = normalize(vNormal);");
  };
  m.customProgramCacheKey = () => "leafy" + vertex("");
  return m;
}
/** Soft edges where the picture has several samples for each pixel. */
const cutout = { side: THREE.DoubleSide, alphaTest: 0.32, alphaToCoverage: true } as const;

/** Turns a far tree towards the camera, and picks one of its two pictures,
 *  as it is or mirrored. */
const facing = (s: string) => (s && s
  .replace("#include <uv_vertex>", `#include <uv_vertex>
    vec2 chance = fract(instanceMatrix[3].xz * vec2(0.731, 0.519));
    vMapUv.x = ((chance.x < 0.5 ? uv.x : 1.0 - uv.x) + step(0.5, chance.y)) * 0.5;`)
  .replace("#include <project_vertex>", `
    vec3 foot = instanceMatrix[3].xyz;
    vec2 to = normalize(cameraPosition.xz - foot.xz);
    vec3 aside = vec3(to.y, 0.0, -to.x);
    vec4 mvPosition = viewMatrix * vec4(foot + aside * position.x * length(instanceMatrix[0].xyz) + vec3(0.0, position.y * length(instanceMatrix[1].xyz), 0.0), 1.0);
    gl_Position = projectionMatrix * mvPosition;
    vNormal = (viewMatrix * vec4(normalize(aside * position.x * 0.16 + vec3(to.x, 1.3, to.y) * 0.5), 0.0)).xyz;`)) || "facing";

type Card = { at: THREE.Vector3; right: THREE.Vector3; up: THREE.Vector3; normal: THREE.Vector3; shade: number };
function cards(list: Card[]) {
  const [position, normal, uv, color, index]: number[][] = [[], [], [], [], []];
  for (const c of list) {
    const base = position.length / 3;
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const p = c.at.clone().addScaledVector(c.right, u - 0.5).addScaledVector(c.up, v);
      // The tip hangs down a little.
      position.push(p.x, p.y - v * c.up.length() * 0.08, p.z);
      normal.push(c.normal.x, c.normal.y, c.normal.z);
      uv.push(u, v);
      const s = c.shade * (0.45 + 0.6 * v);
      color.push(s, s, s);
    }
    index.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  g.setIndex(index);
  return g;
}

/** Half the width and the height of each tree, printed by scripts/plants.mjs. */
const SIZE = { fir: { wide: 3.69, high: 12.23 }, leaf: { wide: 4.51, high: 9.52 } };

/** Trees along the track. Close ones have a trunk and clumps of leaves. The
 *  rest are pictures of the same tree (see scripts/plants.mjs). */
export class Trees {
  readonly group = new THREE.Group();
  private kinds: { near: THREE.InstancedMesh; trunk: THREE.InstancedMesh; far: THREE.InstancedMesh; places: { at: THREE.Vector3; matrix: THREE.Matrix4; tint: THREE.Color }[] }[] = [];
  private most = 0;
  private from = new THREE.Vector3(1e9, 0, 0);

  constructor(assets: Assets, ground: ReturnType<typeof land>, place: Place, mood: Mood, seed: number) {
    const r = random(seed + 1);
    const { x0, x1, z0, z1 } = ground.bounds;
    const count = { coast: 1500, forest: 5200, mountain: 1900 }[place];
    const firs = { coast: 0.12, forest: 0.93, mountain: 1 }[place];
    const places: [(typeof this.kinds)[0]["places"], (typeof this.kinds)[0]["places"]] = [[], []];
    const spin = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    let planted = 0;
    for (let tries = 0; planted < count && tries < count * 7; tries++) {
      const [x, z] = [x0 + r() * (x1 - x0), z0 + r() * (z1 - z0)];
      // Woods and clearings, thinning out far from the road.
      const wood = Math.sin(x / 38 + seed) + Math.cos(z / 31 - seed) + 1.1;
      if (r() * 2.4 > wood) continue;
      const { y, away } = ground.height(x, z);
      if (away < 10 || r() < (away - 60) / 330 || y < ground.sea + 1.5) continue;
      const size = (0.75 + r() * 0.75) * (place === "mountain" ? 0.75 : 1.05);
      spin.setFromAxisAngle(up, r() * 6.3);
      const at = new THREE.Vector3(x, y - 0.25, z);
      const matrix = new THREE.Matrix4().compose(at, spin, new THREE.Vector3(size, size * (0.85 + r() * 0.4), size));
      const v = 0.75 + r() * 0.5;
      places[r() < firs ? 0 : 1].push({ at, matrix, tint: new THREE.Color(v * (0.92 + r() * 0.16), v, v * (0.88 + r() * 0.15)) });
      planted++;
    }
    const bark = new THREE.MeshLambertMaterial({ vertexColors: true, color: mood.wet ? "#8a8a8a" : "#ffffff" });
    const dim = new THREE.Color().setScalar(mood.wet ? 0.85 : 1);
    (["fir", "leaf"] as const).forEach((kind, k) => {
      if (!places[k].length) return;
      const [cards, wood] = [assets.plants[kind + "-cards"], assets.plants[kind + "-wood"]];
      const { wide, high } = SIZE[kind];
      const flat = new THREE.PlaneGeometry(wide * 2, high).translate(0, high / 2, 0);
      const near = new THREE.InstancedMesh(cards, leafy(new THREE.MeshLambertMaterial({ map: assets.pictures[kind], color: dim, ...cutout }), mood.snow), 260);
      const stems = new THREE.InstancedMesh(wood, bark, 260);
      const far = new THREE.InstancedMesh(flat, leafy(new THREE.MeshLambertMaterial({ map: assets.pictures[`${kind}Far`], color: dim, ...cutout }), mood.snow, facing), places[k].length);
      for (const mesh of [near, stems, far]) mesh.frustumCulled = false;
      near.castShadow = stems.castShadow = true;
      near.setColorAt(0, dim);
      far.setColorAt(0, dim);
      this.kinds.push({ near, trunk: stems, far, places: places[k] });
      this.group.add(near, stems, far);
    });
  }

  /** At most this many trees made of branches. */
  detail(most: number) {
    this.most = most;
    this.from.x = 1e9;
  }

  /** Chooses which trees are close, each time the camera has moved a little. */
  look(eye: THREE.Vector3, ahead: THREE.Vector3) {
    if (this.from.distanceToSquared(eye) < 36) return;
    this.from.copy(eye);
    for (const k of this.kinds) {
      let [near, far] = [0, 0];
      const reach = 30 + this.most * 0.22;
      for (const p of k.places) {
        const [dx, dz] = [p.at.x - eye.x, p.at.z - eye.z];
        const front = dx * ahead.x + dz * ahead.z;
        const d = Math.hypot(dx, dz);
        if (front < -35 || (d > 60 && front < d * 0.35)) continue;
        if (d < reach && near < this.most) {
          k.near.setMatrixAt(near, p.matrix);
          k.trunk.setMatrixAt(near, p.matrix);
          k.near.setColorAt(near++, p.tint);
        } else {
          k.far.setMatrixAt(far, p.matrix);
          k.far.setColorAt(far++, p.tint);
        }
      }
      k.near.count = k.trunk.count = near;
      k.far.count = far;
      for (const mesh of [k.near, k.trunk, k.far]) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }
  }
}

/** Tufts of grass at the roadside, in groups so that only close ones draw. */
export class Grass {
  readonly group = new THREE.Group();
  private groups: { mesh: THREE.InstancedMesh; at: THREE.Vector3 }[] = [];
  private bushes: THREE.InstancedMesh[] = [];
  on = true;

  constructor(assets: Assets, points: RoadPoint[], ground: ReturnType<typeof land>, place: Place, mood: Mood, seed: number) {
    const r = random(seed + 3);
    const tone = new THREE.Color({ coast: "#fff3c8", forest: "#dfe8cc", mountain: "#ffeec4" }[place]);
    const up = new THREE.Vector3(0, 1, 0);
    const tuft = cards([0.3, 1.9].map((a) => ({ at: new THREE.Vector3(0, -0.04, 0), right: new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), up: new THREE.Vector3(0, 0.55, 0), normal: up, shade: 1 })));
    tuft.deleteAttribute("color");
    const material = leafy(new THREE.MeshLambertMaterial({ map: assets.pictures.tuft, color: tone, ...cutout }), mood.snow);
    const chunk = 24;
    for (let c = 0; c < points.length; c += chunk) {
      const mesh = new THREE.InstancedMesh(tuft, material, chunk * 14);
      const m = new THREE.Matrix4();
      const spin = new THREE.Quaternion();
      for (let i = 0; i < mesh.count; i++) {
        const p = points[(c + Math.floor(i / 14)) % points.length];
        const s = i % 2 ? 1 : -1;
        // Thicker around the rail posts, where nobody mows.
        const out = p.width / 2 + (r() < 0.55 ? 2.7 + r() * 1.3 : 1.2 + r() * 2.6);
        const size = 0.55 + r() * 0.75;
        const [x, y, z] = beside(p, s * out, -0.02);
        spin.setFromAxisAngle(up, r() * 6.3);
        mesh.setMatrixAt(i, m.compose(new THREE.Vector3(x + Math.cos(p.heading) * r() * 2, y, z + Math.sin(p.heading) * r() * 2), spin, new THREE.Vector3(size * 1.2, size, size * 1.2)));
      }
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      this.groups.push({ mesh, at: mesh.boundingSphere!.center });
      this.group.add(mesh);
    }
    // Bushes stand behind the rail, singly and in groups.
    const bushes = leafy(new THREE.MeshLambertMaterial({ map: assets.pictures.shrub, ...cutout }), mood.snow);
    for (const view of [0, 1]) {
      const shape = cards([0.2, 1.3, 2.3].map((a) => ({ at: new THREE.Vector3(0, -0.05, 0), right: new THREE.Vector3(Math.cos(a) * 2.4, 0, Math.sin(a) * 2.4), up: new THREE.Vector3(0, 2.4, 0), normal: up, shade: 1 })));
      shape.deleteAttribute("color");
      const uv = shape.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) + view) / 2);
      const mesh = new THREE.InstancedMesh(shape, bushes, { coast: 260, forest: 420, mountain: 160 }[place]);
      const m = new THREE.Matrix4();
      const spin = new THREE.Quaternion();
      for (let i = 0; i < mesh.count; i++) {
        const p = points[Math.floor((((i * 7) % mesh.count) / mesh.count + r() * 0.01) * points.length) % points.length];
        const [x, , z] = beside(p, (r() < 0.5 ? 1 : -1) * (p.width / 2 + 5.5 + r() ** 2 * 16), 0);
        const { y, away } = ground.height(x, z);
        const size = away < 5 || y < ground.sea + 0.8 ? 0 : 0.5 + r() * 0.6;
        mesh.setMatrixAt(i, m.compose(new THREE.Vector3(x, y, z), spin.setFromAxisAngle(up, r() * 6.3), new THREE.Vector3(size, size, size)));
      }
      mesh.frustumCulled = false;
      this.bushes.push(mesh);
      this.group.add(mesh);
    }
  }

  look(eye: THREE.Vector3) {
    for (const b of this.bushes) b.visible = this.on;
    for (const g of this.groups) g.mesh.visible = this.on && g.at.distanceToSquared(eye) < 95 * 95;
  }
}

/** Boulders among the trees. */
export function rocks(ground: ReturnType<typeof land>, material: THREE.Material, place: Place, seed: number) {
  const r = random(seed + 5);
  const shape = mergeGeometries([new THREE.IcosahedronGeometry(1, 2)]);
  const p = shape.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const k = 0.75 + 0.18 * Math.sin(x * 3.1 + y * 2) + 0.14 * Math.cos(z * 4.3 - x) + 0.08 * Math.sin(y * 7 + z * 5);
    p.setXYZ(i, x * k * 1.25, y * k * 0.8, z * k);
  }
  shape.computeVertexNormals();
  const count = { coast: 90, forest: 130, mountain: 420 }[place];
  const mesh = new THREE.InstancedMesh(shape, material, count);
  const { x0, x1, z0, z1 } = ground.bounds;
  let n = 0;
  for (let tries = 0; n < count && tries < count * 20; tries++) {
    const [x, z] = [x0 + 300 + r() * (x1 - x0 - 600), z0 + 300 + r() * (z1 - z0 - 600)];
    const { y, away } = ground.height(x, z);
    const size = 0.5 + r() ** 3 * 3.4;
    if (away < 9 + size || away > 90) continue;
    mesh.setMatrixAt(n++, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * 0.6, r() * 6, r() * 0.6)), new THREE.Vector3(size, size, size)));
  }
  mesh.count = n;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
