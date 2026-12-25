import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { drawn } from "./assets";
import type { Mood, Place } from "./mood";
import { beside, type RoadPoint } from "./road";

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

const shades = (r: () => number, from: [number, number, number], spread: number) => `hsl(${from[0] + (r() - 0.5) * 22} ${from[1] + (r() - 0.5) * 14}% ${Math.max(3, from[2] + (r() - 0.5) * spread)}%)`;

/** One fir branch, or a spray of leaves, seen from above. */
function foliage(kind: "fir" | "leaf", snow: number) {
  const r = random(kind === "fir" ? 4 : 5);
  const map = drawn(256, 256, (g) => {
    g.lineCap = "round";
    if (kind === "fir") {
      const twig = (x: number, y: number, a: number, long: number, deep: number) => {
        const steps = Math.floor(long / 2.2);
        for (let i = 0; i < steps; i++) {
          const t = i / steps;
          const [px, py] = [x + Math.cos(a) * long * t, y + Math.sin(a) * long * t];
          for (const s of [-1, 1]) {
            const b = a + s * (0.75 + r() * 0.4);
            if (r() < 0.12) continue;
            const l = (7 + r() * 8) * (1 - t * 0.5);
            g.strokeStyle = snow && r() < 0.45 ? `hsl(210 20% ${78 + r() * 16}%)` : shades(r, [112, 30, 27], 22);
            g.lineWidth = 1.7;
            g.beginPath();
            g.moveTo(px, py); g.lineTo(px + Math.cos(b) * l, py + Math.sin(b) * l);
            g.stroke();
          }
          if (deep && i % 13 === 5 && t < 0.86) for (const s of [-1, 1]) twig(px, py, a + s * (0.6 + r() * 0.35), (long * (1 - t) * 0.6 + 10) * (0.7 + r() * 0.5), deep - 1);
        }
        g.strokeStyle = "#2b2118";
        g.lineWidth = deep ? 4 : 2;
        g.beginPath();
        g.moveTo(x, y); g.lineTo(x + Math.cos(a) * long * 0.9, y + Math.sin(a) * long * 0.9);
        g.stroke();
      };
      twig(128, 254, -Math.PI / 2, 236, 2);
    } else {
      for (let i = 0; i < 170; i++) {
        const [a, d] = [r() * 6.3, Math.sqrt(r()) * 112];
        g.save();
        g.translate(128 + Math.cos(a) * d, 128 + Math.sin(a) * d);
        g.rotate(r() * 6.3);
        g.fillStyle = snow && r() < 0.4 ? "hsl(210 20% 86%)" : shades(r, [86, 34, 31], 26);
        g.beginPath();
        g.ellipse(0, 0, 11, 5.5, 0, 0, 6.3);
        g.fill();
        g.restore();
      }
    }
  });
  return map;
}

/** Leaves are lit the same from both sides, or half of them would be black. */
function leafy(m: THREE.MeshLambertMaterial) {
  m.onBeforeCompile = (s) => void (s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\n normal = normalize(vNormal);"));
  return m;
}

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

const TREE = { width: 6, height: 11 };
function tree(kind: "fir" | "leaf") {
  const r = random(kind === "fir" ? 21 : 22);
  const list: Card[] = [];
  if (kind === "fir") {
    const rows = 19;
    for (let row = 0; row < rows; row++) {
      const t = row / rows;
      const [y, long] = [0.9 + t * 9.2 + (r() - 0.5) * 0.3, (2.5 * (1 - t) ** 0.9 + 0.35) * (0.82 + r() * 0.3)];
      const count = 7 - Math.floor(t * 3);
      for (let i = 0; i < count; i++) {
        const a = ((i + r() * 0.5) / count) * Math.PI * 2 + row * 1.9;
        const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
        const fall = -0.62 + t * 1.0 + (r() - 0.5) * 0.45;
        const up = out.clone().setY(fall).normalize().multiplyScalar(long * (0.85 + r() * 0.3));
        const roll = (r() - 0.5) * 1.7;
        const right = new THREE.Vector3(-out.z, roll, out.x).normalize().multiplyScalar(long * 0.8 + 0.35);
        list.push({ at: new THREE.Vector3(0, y, 0), right, up, normal: out.clone().setY(0.75).normalize(), shade: 0.72 + 0.25 * t + r() * 0.2 });
      }
    }
    for (const a of [0, 1.57]) list.push({ at: new THREE.Vector3(0, 9.3, 0), right: new THREE.Vector3(Math.cos(a) * 0.8, 0, Math.sin(a) * 0.8), up: new THREE.Vector3(0, 1.7, 0), normal: new THREE.Vector3(0, 1, 0), shade: 1 });
  } else {
    for (let i = 0; i < 130; i++) {
      const d = new THREE.Vector3(r() - 0.5, r() - 0.42, r() - 0.5).normalize();
      // Several clumps, so that the crown is not a ball.
      const clump = Math.floor(r() * 5);
      const middle = [[0, 7.6, 0], [1.1, 6, 0.6], [-1.2, 6.3, 0.3], [0.2, 5.6, -1.2], [-0.2, 4.9, 1]][clump];
      const wide = 0.75 + r() * 0.75;
      const at = new THREE.Vector3(middle[0] + d.x * wide, middle[1] + d.y * wide, middle[2] + d.z * wide);
      const right = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).cross(d).normalize();
      const up = new THREE.Vector3().crossVectors(right, d.clone().add(new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5))).normalize().multiplyScalar(2);
      list.push({ at: at.addScaledVector(up, -0.5), right: right.multiplyScalar(2), up, normal: d.clone().setY(d.y + 0.95).normalize(), shade: 0.45 + 0.4 * (d.y * 0.5 + 0.5) + r() * 0.2 });
    }
  }
  const trunk = new THREE.CylinderGeometry(0.05, 0.2, kind === "fir" ? 10 : 6, 6, 1, true).translate(0, kind === "fir" ? 5 : 3, 0);
  return { leaves: cards(list), trunk };
}

/** Trees along the track. Close ones are made of branches. The rest are
 *  pictures of the same tree, taken here once. */
export class Trees {
  readonly group = new THREE.Group();
  private kinds: { near: THREE.InstancedMesh; trunk: THREE.InstancedMesh; far: THREE.InstancedMesh; places: { at: THREE.Vector3; matrix: THREE.Matrix4; tint: THREE.Color }[] }[] = [];
  private most = 0;
  private from = new THREE.Vector3(1e9, 0, 0);

  constructor(renderer: THREE.WebGLRenderer, ground: ReturnType<typeof land>, place: Place, mood: Mood, seed: number) {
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
      const size = (0.75 + r() * 0.75) * (place === "mountain" ? 0.8 : 1.15);
      spin.setFromAxisAngle(up, r() * 6.3);
      const at = new THREE.Vector3(x, y - 0.25, z);
      const matrix = new THREE.Matrix4().compose(at, spin, new THREE.Vector3(size, size * (0.85 + r() * 0.4), size));
      const v = 0.75 + r() * 0.5;
      places[r() < firs ? 0 : 1].push({ at, matrix, tint: new THREE.Color(v * (0.92 + r() * 0.16), v, v * (0.88 + r() * 0.15)) });
      planted++;
    }
    const bark = new THREE.MeshLambertMaterial({ color: mood.wet ? "#1b1510" : "#33281e" });
    (["fir", "leaf"] as const).forEach((kind, k) => {
      if (!places[k].length) return;
      const { leaves, trunk } = tree(kind);
      const map = foliage(kind, mood.snow);
      const look = { map, alphaTest: 0.4, side: THREE.DoubleSide, vertexColors: true };
      const picture = photograph(renderer, [new THREE.Mesh(leaves, new THREE.MeshBasicMaterial(look)), new THREE.Mesh(trunk, new THREE.MeshBasicMaterial({ color: bark.color }))]);
      const flat = cards([0, Math.PI / 2].map((a) => ({ at: new THREE.Vector3(), right: new THREE.Vector3(Math.cos(a) * TREE.width, 0, Math.sin(a) * TREE.width), up: new THREE.Vector3(0, TREE.height, 0), normal: new THREE.Vector3(0, 1, 0), shade: 1 })));
      flat.deleteAttribute("color");
      // Undo the hanging tip: a picture of a tree stands straight.
      const p = flat.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) if (p.getY(i) > 1) p.setY(i, TREE.height);
      const dim = new THREE.Color().setScalar(mood.wet ? 0.95 : 1.1);
      const near = new THREE.InstancedMesh(leaves, leafy(new THREE.MeshLambertMaterial({ ...look, color: dim })), 260);
      const stems = new THREE.InstancedMesh(trunk, bark, 260);
      const far = new THREE.InstancedMesh(flat, leafy(new THREE.MeshLambertMaterial({ map: picture, alphaTest: 0.35, side: THREE.DoubleSide, color: dim })), places[k].length);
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

/** A see-through picture of some meshes from the side. */
function photograph(renderer: THREE.WebGLRenderer, what: THREE.Mesh[]) {
  const target = new THREE.WebGLRenderTarget(256, 470, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, colorSpace: THREE.NoColorSpace, type: THREE.HalfFloatType });
  const camera = new THREE.OrthographicCamera(-TREE.width / 2, TREE.width / 2, TREE.height, 0, -10, 10);
  const scene = new THREE.Scene();
  scene.add(...what);
  const old = { tone: renderer.toneMapping, color: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha() };
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor("#0c1a0c", 0);
  renderer.setRenderTarget(target);
  renderer.clear();
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  renderer.toneMapping = old.tone;
  renderer.setClearColor(old.color, old.alpha);
  return target.texture;
}

/** Tufts of grass at the roadside, in groups so that only close ones draw. */
export class Grass {
  readonly group = new THREE.Group();
  private groups: { mesh: THREE.InstancedMesh; at: THREE.Vector3 }[] = [];
  on = true;

  constructor(points: RoadPoint[], place: Place, mood: Mood, seed: number) {
    const r = random(seed + 3);
    const hue: [number, number, number] = place === "mountain" ? [62, 26, 30] : place === "coast" ? [76, 34, 32] : [84, 32, 34];
    const map = drawn(128, 128, (g) => {
      for (let i = 0; i < 70; i++) {
        const x = 14 + r() * 100;
        const tall = 45 + r() * 78;
        const lean = (r() - 0.5) * 46;
        g.fillStyle = mood.snow && r() < 0.4 ? "#dfe6ee" : shades(r, hue, 20);
        g.beginPath();
        g.moveTo(x - 2.4, 128);
        g.quadraticCurveTo(x, 128 - tall * 0.6, x + lean, 128 - tall);
        g.quadraticCurveTo(x + 2, 128 - tall * 0.5, x + 2.4, 128);
        g.fill();
      }
    });
    const up = new THREE.Vector3(0, 1, 0);
    const tuft = cards([0.3, 1.9].map((a) => ({ at: new THREE.Vector3(0, -0.04, 0), right: new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), up: new THREE.Vector3(0, 0.55, 0), normal: up, shade: 1 })));
    const material = leafy(new THREE.MeshLambertMaterial({ map, alphaTest: 0.35, side: THREE.DoubleSide, vertexColors: true }));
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
  }

  look(eye: THREE.Vector3) {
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
