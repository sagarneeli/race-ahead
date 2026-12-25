import * as THREE from "three";
import type { RoadPoint } from "./points";
import { beside } from "./road";

/** Dashes on the road that show the way round. Green: go. Amber: lift off.
 *  Red and wider: brake. The colour depends on how fast the car is now. */
export class DrivingLine {
  readonly mesh: THREE.Mesh;
  private at = { value: 0 };
  private speed = { value: 0 };
  private length: number;

  constructor(points: RoadPoint[], guide: Float32Array) {
    const n = points.length;
    this.length = n * 2;
    const position: number[] = [];
    const dash: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= n; i++) {
      const p = points[i % n];
      const [side, safe] = guide.subarray((i % n) * 2);
      for (const s of [-1, 1]) {
        position.push(...beside(p, side + s * 0.35, 0.06));
        dash.push(s, i * 2, safe);
      }
      if (i < n) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute("dash", new THREE.Float32BufferAttribute(dash, 3));
    g.setIndex(index);
    const lap = { value: this.length };
    // A whole number of dashes fits the lap, so none is cut at the start line.
    const every = { value: this.length / Math.round(this.length / 3) };
    const material = new THREE.ShaderMaterial({
      uniforms: { at: this.at, speed: this.speed, lap, every },
      transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      vertexShader: "attribute vec3 dash; varying vec3 vDash; void main() { vDash = dash; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `uniform float at, speed, lap, every; varying vec3 vDash;
        void main() {
          float ahead = mod(vDash.y - at, lap);
          float over = speed - vDash.z;
          float stop = smoothstep(-0.5, 1.5, over);
          vec3 color = mix(vec3(0.03, 0.75, 0.22), vec3(1.0, 0.5, 0.0), smoothstep(-4.0, -1.0, over));
          color = mix(color, vec3(1.0, 0.03, 0.01), stop);
          // A dash is a line with round ends, in metres.
          float wide = mix(0.2, 0.31, stop);
          vec2 p = vec2(vDash.x * 0.35, (fract(vDash.y / every) - 0.5) * every);
          float off = length(vec2(p.x, max(0.0, abs(p.y) - (0.8 - wide)))) - wide;
          float soft = fwidth(off) + 0.01;
          float alpha = (1.0 - smoothstep(-soft, soft, off)) * smoothstep(3.0, 8.0, ahead) * (1.0 - smoothstep(75.0, 125.0, ahead));
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(color, alpha * 0.88);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
  }

  draw(at: number, speed: number) {
    this.at.value = ((at % this.length) + this.length) % this.length;
    this.speed.value = speed;
  }
}
