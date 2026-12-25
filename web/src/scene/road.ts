import * as THREE from "three";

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

type Strip = { from: (p: RoadPoint) => [side: number, up: number]; to: (p: RoadPoint) => [side: number, up: number]; color: (i: number, p: RoadPoint) => THREE.Color | null };

/** The whole road as one mesh: asphalt, lines, curbs, verges and barriers. */
export function road(points: RoadPoint[], paint: Record<"asphalt" | "line" | "curbA" | "curbB" | "verge" | "barrier" | "earth", string>) {
  const c = Object.fromEntries(Object.entries(paint).map(([k, v]) => [k, new THREE.Color(v)])) as Record<keyof typeof paint, THREE.Color>;
  const half = (p: RoadPoint) => p.width / 2;
  const strips: Strip[] = [{ from: (p) => [-half(p), 0], to: (p) => [half(p), 0], color: () => c.asphalt }];
  strips.push({ from: () => [-0.1, 0.02], to: () => [0.1, 0.02], color: (i) => (i % 6 < 2 ? c.line : null) });
  for (const s of [-1, 1]) {
    const strip = (a: number, b: number, up: number, upTo: number, color: Strip["color"]) => {
      const [near, far] = [(p: RoadPoint): [number, number] => [s * (half(p) + a), up], (p: RoadPoint): [number, number] => [s * (half(p) + b), upTo]];
      strips.push(s > 0 ? { from: near, to: far, color } : { from: far, to: near, color });
    };
    strip(-0.45, -0.25, 0.02, 0.02, () => c.line);
    strip(0, 0.8, 0.03, 0.06, (i, p) => (Math.abs(p.curve) > 0.012 ? (i % 4 < 2 ? c.curbA : c.curbB) : c.verge));
    strip(0.8, 3.2, 0.03, 0, () => c.verge);
    strip(3.2, 3.2, 0, 0.75, () => c.barrier);
    strip(3.2, 3.5, 0.75, 0.75, () => c.barrier);
    strip(3.5, 6, 0.75, -5, () => c.earth);
  }
  const position: number[] = [];
  const color: number[] = [];
  const n = points.length;
  for (const strip of strips) {
    for (let i = 0; i < n; i++) {
      const [p, q] = [points[i], points[(i + 1) % n]];
      const tint = strip.color(i, p);
      if (!tint) continue;
      const corner = (at: RoadPoint, [side, up]: [number, number]) => beside(at, side, up);
      const [a, b, d, e] = [corner(p, strip.from(p)), corner(p, strip.to(p)), corner(q, strip.from(q)), corner(q, strip.to(q))];
      position.push(...a, ...d, ...b, ...b, ...d, ...e);
      for (let k = 0; k < 6; k++) color.push(tint.r, tint.g, tint.b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mesh.receiveShadow = true;
  return mesh;
}
