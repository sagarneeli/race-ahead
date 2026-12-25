import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { drawn } from "./assets";

export type RoadPoint = { x: number; y: number; z: number; heading: number; slope: number; bank: number; width: number; curve: number };

export function readPoints(flat: Float32Array): RoadPoint[] {
  return Array.from({ length: flat.length / 8 }, (_, i) => {
    const [x, y, z, heading, slope, bank, width, curve] = flat.subarray(i * 8, i * 8 + 8);
    return { x, y, z, heading, slope, bank, width, curve };
  });
}

/** A place beside the road: `side` metres right of the middle. */
export function beside(p: RoadPoint, side: number, up = 0): [number, number, number] {
  return [p.x - Math.sin(p.heading) * side, p.y - Math.tan(p.bank) * side + up, p.z + Math.cos(p.heading) * side];
}

/** The rail stands this far from the edge of the road, as in the engine. */
export const WALL = 3.2;

/** A band that follows the road all the way round. `across` gives the points
 *  from left to right at one place. */
function ribbon(points: RoadPoint[], across: (p: RoadPoint, i: number) => [x: number, y: number, z: number][], lane?: (p: RoadPoint, i: number, k: number) => number[]) {
  const position: number[] = [];
  const lanes: number[] = [];
  const index: number[] = [];
  let wide = 0;
  // The first place comes again at the end, so that distances do not jump back.
  for (let i = 0; i <= points.length; i++) {
    const p = points[i % points.length];
    const row = across(p, i);
    wide = row.length;
    row.forEach((at, k) => {
      position.push(...at);
      if (lane) lanes.push(...lane(p, i, k));
    });
  }
  for (let i = 0; i < points.length; i++) for (let k = 0; k < wide - 1; k++) {
    const a = i * wide + k;
    index.push(a, a + 1, a + wide, a + 1, a + wide + 1, a + wide);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  if (lane) g.setAttribute("lane", new THREE.Float32BufferAttribute(lanes, 4));
  g.setIndex(index);
  g.computeVertexNormals();
  if (g.attributes.normal.getY(0) < 0 && !lane) return flip(g);
  return g;
}
function flip(g: THREE.BufferGeometry) {
  const index = g.index!.array;
  for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]];
  g.computeVertexNormals();
  return g;
}

export function road(points: RoadPoint[], ground: (x: number, z: number) => { y: number; away: number }, materials: { asphalt: THREE.Material; ground: THREE.Material }) {
  const group = new THREE.Group();
  const add = (g: THREE.BufferGeometry, m: THREE.Material, casts = false) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = true;
    mesh.castShadow = casts;
    group.add(mesh);
    return mesh;
  };
  const half = (p: RoadPoint) => p.width / 2;

  // The road surface, with curbs at both edges.
  const steps = (p: RoadPoint): [number, number][] => [[-half(p) - 0.9, 0.01], [-half(p) - 0.45, 0.06], [-half(p), 0.01], [0, 0.03], [half(p), 0.01], [half(p) + 0.45, 0.06], [half(p) + 0.9, 0.01]];
  const surface = ribbon(points, (p) => steps(p).map(([s, up]) => beside(p, s, up)), (p, i, k) => [steps(p)[k][0], half(p), i * 2, p.curve]);
  add(surface.attributes.normal.getY(0) < 0 ? flip(surface) : surface, materials.asphalt);

  // Grass beside it, then a bank that runs down into the land.
  for (const s of [-1, 1]) {
    const out = [0.85, 2, WALL + 0.6, 6, 9, 13];
    add(ribbon(points, (p) => {
      const row = out.map((o, k): [number, number, number] => {
        const at = beside(p, s * (half(p) + o), 0.005 - (o > 1 ? 0.04 : 0));
        if (k < 3) return at;
        const land = ground(at[0], at[2]);
        const t = (k - 2) / 3;
        // Another stretch of road may be close by: stay under it.
        const clear = land.away > o * 0.75;
        return [at[0], clear ? at[1] + (land.y - 0.5 - at[1]) * (t * t * (3 - 2 * t)) : land.y - 1.2, at[2]];
      });
      return s > 0 ? row : row.reverse();
    }), materials.ground);
  }

  // Steel rails on posts.
  const steel = new THREE.MeshStandardMaterial({ color: "#aeb4b8", metalness: 0.85, roughness: 0.42, side: THREE.DoubleSide });
  const shape: [up: number, out: number][] = [[0.42, 0.05], [0.47, -0.03], [0.53, -0.03], [0.58, 0.05], [0.64, -0.03], [0.7, -0.03], [0.75, 0.05]];
  for (const s of [-1, 1]) add(ribbon(points, (p) => shape.map(([up, o]) => beside(p, s * (half(p) + WALL + 0.05 + o), up))), steel, true);
  const post = new THREE.BoxGeometry(0.12, 1.1, 0.09).translate(0, 0.2, 0);
  const lamp = new THREE.BoxGeometry(0.05, 0.1, 0.1).translate(-0.05, 0.86, 0);
  const every = 2;
  const posts = new THREE.InstancedMesh(post, steel, Math.floor(points.length / every) * 2);
  const lights = new THREE.InstancedMesh(lamp, new THREE.MeshStandardMaterial({ color: "#200", emissive: "#ffffff", emissiveIntensity: 0.55 }), posts.count);
  const m = new THREE.Matrix4();
  for (let i = 0; i < posts.count; i++) {
    const p = points[Math.floor(i / 2) * every];
    const s = i % 2 ? 1 : -1;
    m.makeRotationY(-p.heading).setPosition(...beside(p, s * (half(p) + WALL + 0.2)));
    posts.setMatrixAt(i, m);
    lights.setMatrixAt(i, m);
    lights.setColorAt(i, new THREE.Color(s > 0 ? "#ff3020" : "#ffd9a0"));
  }
  posts.castShadow = true;
  group.add(posts, lights);

  // Arrow boards on the outside of tight corners.
  const arrows = drawn(256, 128, (g) => {
    g.fillStyle = "#c3161c";
    g.fillRect(0, 0, 256, 128);
    g.strokeStyle = "#f4f2ec";
    g.lineWidth = 26;
    g.lineJoin = "miter";
    for (const x of [28, 108, 188]) {
      g.beginPath();
      g.moveTo(x, -6); g.lineTo(x + 52, 64); g.lineTo(x, 134);
      g.stroke();
    }
  });
  const boards: THREE.Matrix4[] = [];
  let last = -99;
  points.forEach((p, i) => {
    if (Math.abs(p.curve) < 0.022 || i - last < 6) return;
    last = i;
    const s = -Math.sign(p.curve);
    const [x, y, z] = beside(p, s * (half(p) + WALL + 1.1), 1.35);
    // The board faces the cars that are coming. Its arrows point into the bend.
    boards.push(new THREE.Matrix4().makeRotationY(-p.heading - Math.PI / 2 - s * 0.5).setPosition(x, y, z));
    if (s > 0) boards.at(-1)!.multiply(new THREE.Matrix4().makeRotationZ(Math.PI));
  });
  const board = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.9, 0.95), new THREE.MeshStandardMaterial({ map: arrows, emissiveMap: arrows, emissive: "#ffffff", emissiveIntensity: 0.12, roughness: 0.5, side: THREE.DoubleSide }), boards.length);
  boards.forEach((b, i) => board.setMatrixAt(i, b));
  board.castShadow = true;
  group.add(board, gantry(points[0], half(points[0]) + WALL + 0.8));
  return group;
}

/** The bridge over the start line. */
function gantry(p: RoadPoint, side: number) {
  const group = new THREE.Group();
  const frame = new THREE.MeshStandardMaterial({ color: "#23272c", metalness: 0.7, roughness: 0.4 });
  const bars: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) for (const o of [-0.4, 0.4]) bars.push(new THREE.BoxGeometry(0.16, 8.2, 0.16).translate(o, 3.1, s * side));
  for (const y of [5.6, 7]) for (const o of [-0.4, 0.4]) bars.push(new THREE.BoxGeometry(0.12, 0.12, side * 2).translate(o, y, 0));
  const steel = new THREE.Mesh(mergeGeometries(bars), frame);
  steel.castShadow = true;
  const sign = drawn(1024, 80, (g) => {
    g.fillStyle = "#0c0f12";
    g.fillRect(0, 0, 1024, 80);
    g.fillStyle = "#ff4b26";
    for (let x = 0; x < 1024; x += 64) if (x < 300 || x > 660) { g.beginPath(); g.moveTo(x, 80); g.lineTo(x + 30, 0); g.lineTo(x + 50, 0); g.lineTo(x + 20, 80); g.fill(); }
    g.fillStyle = "#ffffff";
    g.font = "800 58px Saira Variable, system-ui";
    g.textAlign = "center";
    g.fillText("RACE AHEAD", 512, 61);
  });
  const cloth = new THREE.MeshStandardMaterial({ map: sign, emissiveMap: sign, emissive: "#ffffff", emissiveIntensity: 0.5, roughness: 0.6 });
  for (const s of [-1, 1]) {
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(side * 2 - 0.4, 1.3), cloth);
    banner.position.set(s * 0.5, 6.3, 0);
    banner.rotation.y = (s * Math.PI) / 2;
    group.add(banner);
  }
  group.add(steel);
  group.position.set(p.x, p.y, p.z);
  group.rotation.y = -p.heading;
  return group;
}
