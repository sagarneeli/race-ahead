import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { CAR, PER_CAR } from "../engine/game";

function box(w: number, h: number, l: number, x: number, y: number, z: number, color: string, taper = 1) {
  const g = new THREE.BoxGeometry(l, h, w).toNonIndexed();
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setXYZ(i, p.getX(i) * taper, p.getY(i), p.getZ(i) * (0.5 + taper / 2));
  g.translate(z, y, x);
  g.computeVertexNormals();
  const c = new THREE.Color(color);
  g.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: p.count }, () => [c.r, c.g, c.b]).flat(), 3));
  g.deleteAttribute("uv");
  return g;
}

/** A simple car, about 4.2 m long, facing along x. */
function shape(body: string) {
  const parts = [
    box(1.8, 0.5, 4.2, 0, 0.55, 0, body, 0.96),
    box(1.5, 0.5, 2.0, 0, 1.03, -0.25, "#1d2730", 0.72),
    box(1.45, 0.06, 1.3, 0, 1.3, -0.25, body),
    box(1.7, 0.08, 0.35, 0, 1.12, -1.95, body),
    box(0.1, 0.4, 0.2, 0.6, 0.95, -1.95, "#1d2730"),
    box(0.1, 0.4, 0.2, -0.6, 0.95, -1.95, "#1d2730"),
    box(1.5, 0.14, 0.05, 0, 0.62, 2.1, "#fff6d8"),
    box(1.5, 0.14, 0.05, 0, 0.66, -2.1, "#e8452f"),
  ];
  for (const x of [-0.85, 0.85]) for (const z of [-1.3, 1.35]) {
    const wheel = new THREE.CylinderGeometry(0.36, 0.36, 0.3, 10).toNonIndexed();
    wheel.rotateX(Math.PI / 2);
    wheel.translate(z, 0.36, x);
    wheel.deleteAttribute("uv");
    wheel.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(wheel.attributes.position.count * 3).fill(0.03), 3));
    parts.push(wheel);
  }
  return mergeGeometries(parts);
}

const angle = (a: number, b: number, t: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

export class Cars {
  readonly group = new THREE.Group();
  private turn = new THREE.Euler(0, 0, 0, "YZX");

  constructor(colors: string[]) {
    const material = new THREE.MeshLambertMaterial({ vertexColors: true });
    for (const color of colors) {
      const mesh = new THREE.Mesh(shape(color), material);
      mesh.castShadow = true;
      this.group.add(mesh);
    }
  }

  /** Where a car is, `t` of the way between two steps. */
  static at(before: Float32Array, now: Float32Array, car: number, t: number) {
    const o = car * PER_CAR;
    const mix = (k: number) => before[o + k] + (now[o + k] - before[o + k]) * t;
    return { x: mix(CAR.x), y: mix(CAR.y), z: mix(CAR.z), heading: angle(before[o + CAR.heading], now[o + CAR.heading], t), slope: mix(CAR.slope), bank: mix(CAR.bank), speed: mix(CAR.speed), slide: mix(CAR.slide) };
  }

  draw(before: Float32Array, now: Float32Array, t: number) {
    this.group.children.forEach((mesh, i) => {
      const c = Cars.at(before, now, i, t);
      mesh.position.set(c.x, c.y, c.z);
      // Bodies lean out of a slide a little.
      mesh.rotation.copy(this.turn.set(c.bank + c.slide * 0.012, -c.heading, Math.atan(c.slope)));
    });
  }
}
