import * as THREE from "three";
import type { RoadPoint } from "./road";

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

/** Land around the road: level with it nearby, rolling hills further off. */
export function land(points: RoadPoint[], colors: { low: string; high: string }, seed: number) {
  const EDGE = 260;
  const xs = points.map((p) => p.x);
  const zs = points.map((p) => p.z);
  const [x0, x1, z0, z1] = [Math.min(...xs) - EDGE, Math.max(...xs) + EDGE, Math.min(...zs) - EDGE, Math.max(...zs) + EDGE];
  const cells = 110;
  const sparse = points.filter((_, i) => i % 3 === 0);
  const turn = random(seed)() * 6;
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
    const hills = 10 + 9 * Math.sin(x / 61 + turn) + 8 * Math.cos(z / 47 - turn) + 5 * Math.sin((x + z) / 29);
    const far = Math.min(1, Math.max(0, (away - 14) / 90));
    const base = Math.min(sum / total, lowest) - 2.2;
    return { y: base + far * far * hills * 1.6 + Math.min(1, Math.max(0, (away - 9) / 12)) * 1.6, away };
  };
  const geometry = new THREE.PlaneGeometry(x1 - x0, z1 - z0, cells, cells);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
  const position = geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < position.count; i++) position.setY(i, height(position.getX(i), position.getZ(i)).y);
  const flat = geometry.toNonIndexed();
  flat.computeVertexNormals();
  const [low, high] = [new THREE.Color(colors.low), new THREE.Color(colors.high)];
  const at = flat.attributes.position as THREE.BufferAttribute;
  const color = new Float32Array(at.count * 3);
  const top = Math.max(...points.map((p) => p.y)) + 20;
  for (let i = 0; i < at.count; i += 3) {
    const y = (at.getY(i) + at.getY(i + 1) + at.getY(i + 2)) / 3;
    const tint = low.clone().lerp(high, Math.min(1, Math.max(0, y / top)));
    for (let k = 0; k < 3; k++) tint.toArray(color, (i + k) * 3);
  }
  flat.setAttribute("color", new THREE.BufferAttribute(color, 3));
  const mesh = new THREE.Mesh(flat, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.receiveShadow = true;
  return { mesh, height, bounds: { x0, x1, z0, z1 } };
}

/** Trees around the track, drawn together. */
export function plants(ground: ReturnType<typeof land>, colors: string[], seed: number, count = 1600) {
  const r = random(seed + 1);
  const { x0, x1, z0, z1 } = ground.bounds;
  const places: THREE.Matrix4[] = [];
  const spin = new THREE.Quaternion();
  for (let tries = 0; places.length < count && tries < count * 6; tries++) {
    const [x, z] = [x0 + r() * (x1 - x0), z0 + r() * (z1 - z0)];
    const { y, away } = ground.height(x, z);
    // Trees thin out away from the road, where nobody looks closely.
    if (away < 9 || r() < (away - 30) / 160) continue;
    const size = 0.7 + r() * 0.9;
    spin.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 6.3);
    places.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y - 0.4, z), spin, new THREE.Vector3(size, size * (0.8 + r() * 0.5), size)));
  }
  const tree = new THREE.ConeGeometry(2.1, 7.5, 6);
  tree.translate(0, 4.4, 0);
  const mesh = new THREE.InstancedMesh(tree, new THREE.MeshLambertMaterial({ flatShading: true }), places.length);
  places.forEach((m, i) => {
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, new THREE.Color(colors[Math.floor(r() * colors.length)]));
  });
  mesh.castShadow = true;
  const all = places.length;
  return { mesh, show: (part: number) => void (mesh.count = Math.round(all * part)) };
}
