import * as THREE from "three";
import { CAR, PER_CAR } from "../engine/game";
import type { Assets } from "./assets";
import { drawn } from "./assets";
import { kit, PAINTWORK, stickers, wing } from "./bodywork";
import type { Mood } from "./mood";

const angle = (a: number, b: number, t: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

/** Hubs from scripts/assets.mjs: forward, up, right. */
const HUBS: [number, number, number][] = [[1.38, 0.357, -0.88], [1.38, 0.357, 0.88], [-1.222, 0.357, -0.895], [-1.222, 0.357, 0.895]];
const RADIUS = 0.357;
/** The wheels of the model stand out past its body. */
const SLIM = new THREE.Vector3(1, 1, 0.76);
const NEAR = 11;

/** Polished surfaces show the trees and the road going by, not only the sky.
 *  The line of trees is worked out from where the reflection would meet it. */
function reflect(s: THREE.WebGLProgramParametersWithUniforms, assets: Assets, mood: Mood, coat: boolean) {
  const { r, g, b } = assets.sky.horizon.clone().multiplyScalar(mood.skyLight);
  s.uniforms.noiseMap = { value: assets.noise };
  s.uniforms.woods = { value: new THREE.Color(r * 0.17, g * 0.2, b * 0.13) };
  s.uniforms.tar = { value: new THREE.Color(r * 0.22, g * 0.22, b * 0.22) };
  s.vertexShader = "varying vec3 vWorld;\n" + s.vertexShader.replace("#include <project_vertex>", `#include <project_vertex>
    vWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;`);
  s.fragmentShader = `varying vec3 vWorld; uniform sampler2D noiseMap; uniform vec3 woods, tar;
    vec3 around(vec3 seen, vec3 n, vec3 eye, float rough) {
      vec3 r = normalize((vec4(reflect(-eye, n), 0.0) * viewMatrix).xyz);
      vec2 met = vWorld.xz + r.xz / max(0.15, length(r.xz)) * 16.0;
      float tall = 0.07 + 0.3 * texture2D(noiseMap, met * 0.021).g + 0.09 * texture2D(noiseMap, met * 0.13).r;
      float soft = 0.015 + rough * 0.5;
      seen = mix(woods, seen, smoothstep(tall - soft, tall + soft, r.y));
      return mix(tar, seen, smoothstep(-soft, soft, r.y + 0.01));
    }\n` + s.fragmentShader.replace("#include <lights_fragment_maps>", `#include <lights_fragment_maps>
      radiance = around(radiance, geometryNormal, geometryViewDir, material.roughness);
      ${coat ? "clearcoatRadiance = around(clearcoatRadiance, geometryClearcoatNormal, geometryViewDir, 0.0);" : ""}`);
}

/** Every vertex says how it looks: metal, rough, painted, and which light it
 *  belongs to. One material can then draw the whole car. */
function shell(assets: Assets, mood: Mood) {
  const ink = stickers();
  const m = new THREE.MeshPhysicalMaterial({ clearcoat: 1, clearcoatRoughness: 0.04 });
  m.onBeforeCompile = (s) => {
    s.uniforms.lamps = { value: mood.lamps };
    s.uniforms.stickers = { value: ink };
    s.vertexShader = "attribute vec4 tint; attribute vec4 look; attribute vec4 paint; attribute vec2 badge; varying vec3 vSpot; varying vec3 vFace; varying vec2 vBadge; varying vec3 vTint; varying vec4 vLook; varying vec4 vPaint;\n" +
      s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vTint = tint.rgb * tint.rgb; vLook = look; vPaint = paint; vSpot = position; vFace = normal; vBadge = badge;");
    s.fragmentShader = "uniform float lamps; varying vec3 vTint; varying vec4 vLook; varying vec4 vPaint;\n" + PAINTWORK.head + s.fragmentShader
      .replace("#include <map_fragment>", PAINTWORK.color)
      .replace("#include <normal_fragment_maps>", PAINTWORK.flakes)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vLook.g;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vLook.r;")
      .replace("#include <emissivemap_fragment>", `
        float head = step(0.25, vLook.a) * step(vLook.a, 0.4); float tail = step(0.6, vLook.a) * step(vLook.a, 0.72);
        totalEmissiveRadiance = vec3(1.0, 0.95, 0.85) * head * (0.5 + 5.0 * lamps) + vec3(1.0, 0.012, 0.006) * (tail + bar) * (0.35 + 0.9 * lamps + 2.4 * vPaint.a);`)
      .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\n material.clearcoat *= vLook.b;");
    reflect(s, assets, mood, true);
  };
  return m;
}

export type Placed = ReturnType<typeof Cars.at> & { brake: number };

export class Cars {
  readonly group = new THREE.Group();
  readonly placed: Placed[] = [];
  private body: Record<"near" | "far", { body: THREE.InstancedMesh; glass: THREE.InstancedMesh; wheel: THREE.InstancedMesh; paint: THREE.InstancedBufferAttribute; badge: THREE.InstancedBufferAttribute }>;
  private kit: THREE.InstancedMesh;
  private wing: THREE.InstancedMesh;
  readonly shade: THREE.InstancedMesh;
  private caster: THREE.InstancedMesh;
  private colors: THREE.Color[];
  private spin: number[];
  private steer: number[];
  private speeds: number[];
  private brakes: number[];

  /** A ghost is a car that light passes through and that throws no shadow. */
  constructor(assets: Assets, colors: string[], mood: Mood, private ghost = false) {
    this.colors = colors.map((c) => new THREE.Color(c));
    const n = colors.length;
    [this.spin, this.steer, this.speeds, this.brakes] = Array.from({ length: 4 }, () => Array<number>(n).fill(0));
    const material = shell(assets, mood);
    if (ghost) Object.assign(material, { transparent: true, opacity: 0.26 });
    const glass = new THREE.MeshStandardMaterial({ color: "#06080a", metalness: 0.1, roughness: 0.03, transparent: true, opacity: 0.76 });
    glass.onBeforeCompile = (s) => reflect(s, assets, mood, false);
    const make = (level: "near" | "far") => {
      const paint = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
      const badge = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2);
      const wheelPaint = new THREE.InstancedBufferAttribute(new Float32Array(n * 16), 4);
      const body = new THREE.InstancedMesh(assets.car["body-" + level].clone().setAttribute("paint", paint).setAttribute("badge", badge), material, n);
      const windows = new THREE.InstancedMesh(assets.car["glass-" + level], glass, n);
      const wheel = new THREE.InstancedMesh(assets.car["wheel-" + level].clone().setAttribute("paint", wheelPaint), material, n * 4);
      body.receiveShadow = level === "near";
      windows.renderOrder = 1;
      for (const mesh of [body, windows, wheel]) {
        mesh.frustumCulled = false;
        this.group.add(mesh);
      }
      return { body, glass: windows, wheel, paint, badge };
    };
    this.body = { near: make("near"), far: make("far") };
    // Racing parts. They follow the near bodies first, then the far ones.
    const paint = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
    this.kit = new THREE.InstancedMesh(kit().setAttribute("paint", paint), material, n);
    this.wing = new THREE.InstancedMesh(wing().setAttribute("paint", paint), material, n);
    this.wing.castShadow = true;
    this.kit.frustumCulled = this.wing.frustumCulled = false;
    this.group.add(this.kit, this.wing);
    // A soft shadow right under the car, even without sun.
    const soft = drawn(64, 128, (g) => {
      g.filter = "blur(5px)";
      g.fillStyle = "#000";
      g.fillRect(10, 11, 44, 106);
    });
    this.shade = new THREE.InstancedMesh(new THREE.PlaneGeometry(3.3, 5.8).rotateX(-Math.PI / 2).rotateY(Math.PI / 2), new THREE.MeshBasicMaterial({ map: soft, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), n);
    // The simple body casts every shadow. Nobody sees the difference.
    this.caster = new THREE.InstancedMesh(assets.car["body-far"], new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), n);
    this.caster.castShadow = true;
    this.shade.frustumCulled = this.caster.frustumCulled = false;
    this.group.add(this.shade, this.caster);
    if (ghost) this.shade.visible = this.caster.visible = this.wing.castShadow = false;
  }

  /** As many cars as there are colors, up to the first number. */
  use(colors: string[]) {
    this.colors = colors.map((c) => new THREE.Color(c));
    for (const k of [this.spin, this.steer, this.speeds, this.brakes]) k.fill(0);
    this.placed.length = this.shade.count = this.caster.count = colors.length;
  }

  /** Where a car is, `t` of the way between two steps. */
  static at(before: Float32Array, now: Float32Array, car: number, t: number) {
    const o = car * PER_CAR;
    const mix = (k: number) => before[o + k] + (now[o + k] - before[o + k]) * t;
    return { x: mix(CAR.x), y: mix(CAR.y), z: mix(CAR.z), heading: angle(before[o + CAR.heading], now[o + CAR.heading], t), slope: mix(CAR.slope), bank: mix(CAR.bank), speed: mix(CAR.speed), slide: mix(CAR.slide), boost: now[o + CAR.boost] };
  }

  /** Without a graphics chip even the nearest cars are the simple ones. */
  detailed = true;
  private turn = new THREE.Euler(0, 0, 0, "YZX");
  private spot = new THREE.Matrix4();
  private part = new THREE.Matrix4();
  private wheelTurn = new THREE.Euler(0, 0, 0, "YZX");

  draw(before: Float32Array, now: Float32Array, t: number, passed: number, eye: THREE.Vector3) {
    const used = { near: 0, far: 0 };
    let fitted = 0;
    for (let i = 0; i < this.colors.length; i++) {
      const c = Cars.at(before, now, i, t);
      const o = i * PER_CAR;
      const turning = Math.atan2(Math.sin(now[o + CAR.heading] - before[o + CAR.heading]), Math.cos(now[o + CAR.heading] - before[o + CAR.heading])) * 60;
      const ease = 1 - Math.exp(-passed * 9);
      const want = Math.max(-0.5, Math.min(0.5, Math.atan2(2.6 * turning, Math.max(6, c.speed)) - Math.atan2(c.slide, Math.max(8, c.speed)) * 0.8));
      this.steer[i] += (want - this.steer[i]) * ease;
      this.spin[i] -= (c.speed / RADIUS) * passed;
      const slower = passed > 0 ? (this.speeds[i] - c.speed) / passed : 0;
      this.speeds[i] = c.speed;
      this.brakes[i] += ((slower > 4 ? 1 : 0) - this.brakes[i]) * (1 - Math.exp(-passed * 14));
      this.placed[i] = { ...c, brake: this.brakes[i] };

      // Bodies lean out of a slide, and dip when they brake.
      this.spot.makeRotationFromEuler(this.turn.set(c.bank + c.slide * 0.01, -c.heading, Math.atan(c.slope) - this.brakes[i] * 0.012)).setPosition(c.x, c.y + 0.02, c.z);
      this.caster.setMatrixAt(i, this.spot);
      this.shade.setMatrixAt(i, this.part.makeRotationFromEuler(this.turn.set(c.bank, -c.heading, Math.atan(c.slope))).setPosition(c.x, c.y + 0.045, c.z));
      // A car this close to the eye would only hide the race.
      if ((i > 0 || this.ghost) && Math.hypot(c.x - eye.x, c.z - eye.z) < 3.6) continue;

      const far = !this.detailed || (i > 0 && (c.x - eye.x) ** 2 + (c.z - eye.z) ** 2 > NEAR * NEAR) ? "far" : "near";
      const [k, set] = [used[far]++, this.body[far]];
      set.body.setMatrixAt(k, this.spot);
      set.glass.setMatrixAt(k, this.spot);
      set.paint.setXYZW(k, this.colors[i].r, this.colors[i].g, this.colors[i].b, this.brakes[i]);
      set.badge.setXY(k, i, i % 4);
      const bits = this.kit.geometry.attributes.paint as THREE.InstancedBufferAttribute;
      bits.setXYZW(fitted, this.colors[i].r, this.colors[i].g, this.colors[i].b, this.brakes[i]);
      this.wing.setMatrixAt(fitted, this.spot);
      this.kit.setMatrixAt(fitted++, this.spot);
      HUBS.forEach((h, w) => {
        // Wheels on the right are the left one, turned round.
        const right = w % 2;
        this.wheelTurn.set(0, (right ? Math.PI : 0) - (w < 2 ? this.steer[i] : 0), right ? -this.spin[i] : this.spin[i]);
        this.part.makeRotationFromEuler(this.wheelTurn).scale(SLIM).setPosition(...h).premultiply(this.spot);
        set.wheel.setMatrixAt(k * 4 + w, this.part);
      });
    }
    for (const level of ["near", "far"] as const) {
      const set = this.body[level];
      set.body.count = set.glass.count = used[level];
      set.wheel.count = used[level] * 4;
      for (const mesh of [set.body, set.glass, set.wheel]) mesh.instanceMatrix.needsUpdate = true;
      set.paint.needsUpdate = set.badge.needsUpdate = true;
    }
    this.kit.count = this.wing.count = fitted;
    this.kit.instanceMatrix.needsUpdate = this.wing.instanceMatrix.needsUpdate = true;
    this.kit.geometry.attributes.paint.needsUpdate = true;
    this.shade.instanceMatrix.needsUpdate = this.caster.instanceMatrix.needsUpdate = true;
  }
}
