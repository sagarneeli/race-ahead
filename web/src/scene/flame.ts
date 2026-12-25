import * as THREE from "three";
import { drawn } from "./assets";
import type { Placed } from "./cars";

const PIPES = [-0.5, 0.5];

/** Blue flames from the exhausts while nitro burns. */
export class Flames {
  readonly mesh: THREE.InstancedMesh;
  private power: number[] = [];
  private m = new THREE.Matrix4();
  private color = new THREE.Color();

  constructor(cars: number) {
    const map = drawn(128, 32, (g) => {
      for (let x = 0; x < 128; x++) {
        const t = x / 127;
        const wide = 15 * (1 - t) ** 0.7 * Math.min(1, t * 9 + 0.35);
        const f = g.createLinearGradient(0, 16 - wide, 0, 16 + wide);
        const a = (1 - t) ** 1.3;
        f.addColorStop(0, "rgba(20,80,255,0)");
        f.addColorStop(0.3, `rgba(40,130,255,${a * 0.6})`);
        f.addColorStop(0.5, `rgba(${230 - 170 * t},${240 - 90 * t},255,${a})`);
        f.addColorStop(0.7, `rgba(40,130,255,${a * 0.6})`);
        f.addColorStop(1, "rgba(20,80,255,0)");
        g.fillStyle = f;
        g.fillRect(x, 0, 1, 32);
      }
    });
    // Two sheets crossed, running back from the pipe.
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([0, -1, 0, 0, 1, 0, -1, -1, 0, -1, 1, 0, 0, 0, -1, 0, 0, 1, -1, 0, -1, -1, 0, 1], 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 0, 1, 1, 0, 0, 0, 1, 1, 0, 1, 1], 2));
    g.setIndex([0, 1, 2, 1, 3, 2, 4, 5, 6, 5, 7, 6]);
    this.mesh = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ map, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }), cars * PIPES.length);
    this.mesh.setColorAt(0, this.color);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  draw(cars: Placed[], passed: number, bright: number) {
    let n = 0;
    cars.forEach((c, i) => {
      const p = (this.power[i] = (this.power[i] ?? 0) + ((c.boost ? 1 : 0) - (this.power[i] ?? 0)) * (1 - Math.exp(-passed * (c.boost ? 16 : 9))));
      if (p < 0.03) return;
      const [cos, sin] = [Math.cos(c.heading), Math.sin(c.heading)];
      for (const side of PIPES) {
        const flicker = 0.75 + Math.random() * 0.5;
        this.m.makeRotationY(-c.heading).scale(new THREE.Vector3(0.95 * p * flicker, 0.13 * (0.6 + 0.4 * p), 0.13 * (0.6 + 0.4 * p)))
          .setPosition(c.x - cos * 1.9 - sin * side, c.y + 0.3 - c.slope * 1.9, c.z - sin * 1.9 + cos * side);
        this.mesh.setMatrixAt(n, this.m);
        this.mesh.setColorAt(n++, this.color.setScalar(bright * p));
      }
    });
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor!.needsUpdate = true;
  }
}
