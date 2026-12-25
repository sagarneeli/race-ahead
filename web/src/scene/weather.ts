import * as THREE from "three";
import { drawn } from "./assets";
import type { Placed } from "./cars";
import type { Mood } from "./mood";

const BOX = 40;

/** Rain or snow in a box that moves with the camera. The graphics chip moves
 *  each drop, so it costs almost no time. */
export function falling(kind: "rain" | "snow", light: number, count = 3800) {
  const rain = kind === "rain";
  const drop = new Float32Array(count * 3).map(() => Math.random() * BOX);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0], 3));
  g.setIndex([0, 1, 2, 1, 3, 2]);
  g.setAttribute("drop", new THREE.InstancedBufferAttribute(drop, 3));
  g.instanceCount = count;
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { time: { value: 0 }, eye: { value: new THREE.Vector3() }, lean: { value: new THREE.Vector3() }, light: { value: light } },
    vertexShader: `
      uniform float time; uniform vec3 eye; uniform vec3 lean; attribute vec3 drop; varying vec2 vAt; varying float vFade;
      const float B = ${BOX.toFixed(1)};
      void main() {
        vec3 p = drop; p.y -= time * ${rain ? "24.0" : "2.6"};
        ${rain ? "" : "p.x += sin(time + drop.z) * 0.6; p.z += cos(time * 0.8 + drop.x) * 0.6;"}
        p = mod(p - eye, B) - B * 0.5 + eye;
        vec3 tall = ${rain ? "vec3(0.0, 0.62, 0.0) - lean * 0.026" : "vec3(0.0, 0.045, 0.0) - lean * 0.002"};
        vec3 side = normalize(cross(tall, p - eye)) * ${rain ? "0.011" : "0.045"};
        vec4 seen = viewMatrix * vec4(p + side * position.x * 2.0 + tall * position.y, 1.0);
        vAt = position.xy; vFade = smoothstep(0.6, 3.0, -seen.z) * smoothstep(20.0, 9.0, -seen.z);
        gl_Position = projectionMatrix * seen;
      }`,
    fragmentShader: `uniform float light; varying vec2 vAt; varying float vFade;
      void main() { float a = ${rain ? "(1.0 - abs(vAt.x) * 2.0) * sin(vAt.y * 3.14) * 0.34" : "smoothstep(0.5, 0.2, length(vAt - vec2(0.0, 0.5))) * 0.9"};
        gl_FragColor = vec4(vec3(0.82, 0.88, 0.95) * light, a * vFade); }`,
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return {
    mesh,
    show: (part: number) => void (g.instanceCount = Math.round(count * part)),
    draw(time: number, camera: THREE.Vector3, velocity: THREE.Vector3) {
      material.uniforms.time.value = time % 1000;
      material.uniforms.eye.value.copy(camera);
      material.uniforms.lean.value.copy(velocity);
    },
  };
}

/** Water thrown up by the tyres, or smoke from a slide. */
export class Spray {
  readonly mesh: THREE.Points;
  part = 1;
  private static MOST = 420;
  private life = new Float32Array(Spray.MOST);
  private speed = new Float32Array(Spray.MOST * 3);
  private at = new THREE.BufferAttribute(new Float32Array(Spray.MOST * 3), 3);
  private look = new THREE.BufferAttribute(new Float32Array(Spray.MOST * 2), 2);
  private next = 0;
  private owed = 0;

  constructor(private mood: Mood, light: THREE.Color) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", this.at);
    g.setAttribute("look", this.look);
    const puff = drawn(64, 64, (c) => {
      for (let i = 0; i < 26; i++) {
        const a = i * 2.4;
        const d = Math.sqrt(i / 26) * 17;
        const [x, y] = [32 + Math.cos(a) * d, 32 + Math.sin(a) * d];
        const f = c.createRadialGradient(x, y, 0, x, y, 15);
        f.addColorStop(0, "rgba(255,255,255,0.17)");
        f.addColorStop(1, "rgba(255,255,255,0)");
        c.fillStyle = f;
        c.fillRect(0, 0, 64, 64);
      }
    });
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { map: { value: puff }, light: { value: light }, high: { value: 600 } },
      vertexShader: `attribute vec2 look; uniform float high; varying float vA;
        void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); vA = look.y * smoothstep(1.2, 5.0, -p.z);
          gl_Position = projectionMatrix * p; gl_PointSize = min(high * 0.5, look.x * high / -p.z); }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 light; varying float vA;
        void main() { gl_FragColor = vec4(light, texture2D(map, gl_PointCoord).a * vA); #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`.replace("; #include", ";\n#include"),
    });
    this.mesh = new THREE.Points(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  draw(cars: Placed[], passed: number, high: number) {
    (this.mesh.material as THREE.ShaderMaterial).uniforms.high.value = high;
    this.owed = Math.min(3, this.owed + passed * 60 * this.part);
    while (this.owed >= 1) {
      this.owed--;
      for (const c of cars) {
        const much = Math.max(this.mood.wet * Math.min(1, (c.speed - 9) / 28), Math.min(1, (Math.abs(c.slide) - 3.5) / 6));
        if (much <= 0 || Math.random() > much) continue;
        const i = this.next;
        this.next = (this.next + 1) % Spray.MOST;
        const side = Math.random() < 0.5 ? -0.85 : 0.85;
        const [cos, sin] = [Math.cos(c.heading), Math.sin(c.heading)];
        this.at.setXYZ(i, c.x - cos * 1.7 - sin * side, c.y + 0.2, c.z - sin * 1.7 + cos * side);
        const keep = c.speed * (0.4 + Math.random() * 0.2);
        this.speed.set([cos * keep - sin * side * 1.4 + Math.random() - 0.5, 1 + Math.random() * 2.2, sin * keep + cos * side * 1.4 + Math.random() - 0.5], i * 3);
        this.life[i] = 1;
        this.look.setXY(i, 0.5, 0.5 * much);
      }
    }
    for (let i = 0; i < Spray.MOST; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= passed * 1.25;
      const slow = Math.exp(-passed * 1.6);
      for (let k = 0; k < 3; k++) this.speed[i * 3 + k] *= slow;
      this.at.setXYZ(i, this.at.getX(i) + this.speed[i * 3] * passed, this.at.getY(i) + this.speed[i * 3 + 1] * passed, this.at.getZ(i) + this.speed[i * 3 + 2] * passed);
      const life = Math.max(0, this.life[i]);
      this.look.setXY(i, 0.6 + (1 - life) * 3, life * life * 0.5);
    }
    this.at.needsUpdate = this.look.needsUpdate = true;
  }
}

const LAMPS: [forward: number, up: number, side: number, front: boolean][] = [[2.1, 0.61, -0.6, true], [2.1, 0.61, 0.6, true], [-1.53, 0.9, -0.44, false], [-1.53, 0.9, 0.44, false]];

/** The glow around lamps, and their long reflections on a wet road. */
export class Glow {
  readonly group = new THREE.Group();
  private halo: THREE.InstancedMesh;
  private streak: THREE.InstancedMesh;
  get streaks() {
    return this.streak;
  }

  constructor(private mood: Mood, cars: number) {
    const spot = (paint: (g: CanvasRenderingContext2D) => void) => new THREE.MeshBasicMaterial({ map: drawn(64, 64, paint), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    const round = spot((g) => {
      const f = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      f.addColorStop(0, "rgba(255,255,255,1)"); f.addColorStop(0.12, "rgba(255,255,255,0.5)"); f.addColorStop(0.4, "rgba(255,255,255,0.1)"); f.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = f;
      g.fillRect(0, 0, 64, 64);
    });
    const long = spot((g) => {
      for (let y = 0; y < 64; y++) {
        const f = g.createLinearGradient(0, 0, 64, 0);
        const a = Math.sin((y / 63) * Math.PI) ** 1.5 * 0.8;
        f.addColorStop(0.1, "rgba(255,255,255,0)"); f.addColorStop(0.5, `rgba(255,255,255,${a})`); f.addColorStop(0.9, "rgba(255,255,255,0)");
        g.fillStyle = f;
        g.fillRect(0, y, 64, 1);
      }
    });
    long.polygonOffset = true;
    long.polygonOffsetFactor = long.polygonOffsetUnits = -6;
    this.halo = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), round, cars * 4);
    this.streak = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0).rotateX(-Math.PI / 2), long, cars * 4);
    for (const mesh of [this.halo, this.streak]) {
      mesh.frustumCulled = false;
      mesh.renderOrder = 4;
      mesh.setColorAt(0, new THREE.Color());
      this.group.add(mesh);
    }
  }

  private m = new THREE.Matrix4();
  private color = new THREE.Color();

  draw(cars: Placed[], camera: THREE.Camera) {
    let n = 0;
    for (const c of cars) for (const [forward, up, side, front] of LAMPS) {
      const [cos, sin] = [Math.cos(c.heading), Math.sin(c.heading)];
      const [x, y, z] = [c.x + cos * forward - sin * side, c.y + up + c.slope * forward, c.z + sin * forward + cos * side];
      const [dx, dz] = [camera.position.x - x, camera.position.z - z];
      const d = Math.hypot(dx, dz);
      const facing = Math.max(0, ((dx * cos + dz * sin) / d) * (front ? 1 : -1));
      const power = facing * (front ? this.mood.lamps * 0.9 : 0.12 + this.mood.lamps * 0.35 + c.brake * 0.6);
      // Seen from close by, a wide glow would be cut off where it meets the car and the road.
      const size = (front ? 1.25 * Math.min(1, 0.1 + d * 0.055) : 0.8) * (1 + d * 0.014);
      this.m.makeRotationFromQuaternion(camera.quaternion).scale(new THREE.Vector3(size, size, size)).setPosition(x + (dx / d) * 0.12, y, z + (dz / d) * 0.12);
      this.halo.setMatrixAt(n, this.m);
      this.halo.setColorAt(n, front ? this.color.setRGB(power, power * 0.93, power * 0.8) : this.color.setRGB(power, power * 0.05, power * 0.03));
      const wet = this.mood.wet * power * Math.min(1, d / 7) * 0.75;
      // On a wet road a lamp smears towards the eye.
      this.m.makeRotationY(Math.atan2(-dx, -dz)).scale(new THREE.Vector3(0.6, 1, Math.min(7, d * 0.4))).setPosition(x, c.y + 0.05, z);
      this.streak.setMatrixAt(n, this.m);
      this.streak.setColorAt(n++, front ? this.color.setRGB(wet, wet * 0.93, wet * 0.8) : this.color.setRGB(wet, wet * 0.05, wet * 0.03));
    }
    for (const mesh of [this.halo, this.streak]) {
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true;
    }
    this.streak.visible = this.mood.wet > 0;
  }
}
