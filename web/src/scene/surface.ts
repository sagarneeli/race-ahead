import * as THREE from "three";
import type { Assets } from "./assets";
import type { Mirror } from "./film";
import type { Mood, Place } from "./mood";

const HEAD = `
  varying vec3 vAt; varying vec3 vUp;
  uniform sampler2D noiseMap; uniform float wet; uniform float snow;
  // Two scales of one picture, so that its repeats do not show.
  vec3 twice(sampler2D map, vec2 at) { return mix(texture2D(map, at).rgb, texture2D(map, at * 0.23 + 0.37).rgb, 0.4); }
  vec3 bend(vec3 up, vec3 n, float much) { return normalize(up + vec3(n.x, 0.0, -n.y) * much); }
`;

function shaped(material: THREE.MeshStandardMaterial, uniforms: Record<string, THREE.IUniform>, head: string, color: string, rough: string, normal: string, vertex = { head: "", main: "" }, light = "") {
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = "varying vec3 vAt; varying vec3 vUp;\n" + vertex.head + s.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
      vAt = (modelMatrix * vec4(position, 1.0)).xyz; vUp = normal; ${vertex.main}`);
    s.fragmentShader = HEAD + head + "\n" + s.fragmentShader
      .replace("#include <map_fragment>", color)
      .replace("#include <roughnessmap_fragment>", `float roughnessFactor = ${rough};`)
      .replace("#include <normal_fragment_maps>", `normal = normalize((viewMatrix * vec4(${normal}, 0.0)).xyz);`)
      .replace("#include <lights_fragment_maps>", "#include <lights_fragment_maps>\n" + light);
  };
  material.customProgramCacheKey = () => color + rough + normal + light;
  return material;
}

const shared = (a: Assets, mood: Mood) => ({ noiseMap: { value: a.noise }, wet: { value: mood.wet }, snow: { value: mood.snow } });

/** Grass, forest floor and rock, by place, steepness and chance. */
export function groundMaterial(a: Assets, mood: Mood, place: Place) {
  const [main, other] = ({ coast: ["grass", "forest"], forest: ["grass", "forest"], mountain: ["grass", "rock"] } as const)[place];
  const uniforms = {
    ...shared(a, mood),
    tone: { value: new THREE.Color(...(({ coast: [0.6, 0.78, 0.4], forest: [0.4, 0.56, 0.24], mountain: [0.8, 0.82, 0.62] } as const)[place])) },
    mainMap: { value: a.ground[main].color }, otherMap: { value: a.ground[other].color }, rockMap: { value: a.ground.rock.color },
    mainBump: { value: a.ground[main].normal }, rockBump: { value: a.ground.rock.normal },
  };
  return shaped(new THREE.MeshStandardMaterial({ metalness: 0 }), uniforms,
    "uniform sampler2D mainMap, otherMap, rockMap, mainBump, rockBump; uniform vec3 tone; float rocky; float white;",
    `vec2 at = vAt.xz * 0.27;
     vec4 chance = texture2D(noiseMap, vAt.xz * 0.006);
     float fine = texture2D(noiseMap, vAt.xz * 0.05).g;
     rocky = smoothstep(0.86, 0.72, normalize(vUp).y + (fine - 0.5) * 0.14);
     vec3 soil = mix(twice(mainMap, at), twice(otherMap, at * 0.8), smoothstep(0.42, 0.62, chance.r + (fine - 0.5) * 0.3));
     soil *= tone * (0.62 + 0.62 * chance.g);
     vec3 stone = twice(rockMap, vec2(vAt.x + vAt.z, vAt.y) * 0.11);
     diffuseColor.rgb = mix(soil, stone, rocky) * mix(1.0, 0.62, wet);
     white = snow * smoothstep(0.25, 0.5, normalize(vUp).y - 0.35 + (fine - 0.5) * 0.3);
     diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.84, 0.9), white);`,
    "mix(0.95, 0.6, wet * 0.7)",
    `bend(normalize(vUp), mix(texture2D(mainBump, at).xyz, texture2D(rockBump, vec2(vAt.x + vAt.z, vAt.y) * 0.11).xyz, rocky) * 2.0 - 1.0, 0.75 * (1.0 - white * 0.7))`);
}

/** Asphalt with painted lines, curbs, rubber on the racing line and puddles.
 *  Lines are worked out for each pixel, so they stay sharp at any distance. */
export function asphaltMaterial(a: Assets, mood: Mood, place: Place, mirror: Mirror["uniforms"]) {
  const beside = place === "forest" ? "forest" : "grass";
  const uniforms = { ...shared(a, mood), ...mirror, roadMap: { value: a.ground.asphalt.color }, roadBump: { value: a.ground.asphalt.normal }, besideMap: { value: a.ground[beside].color }, time: { value: 0 } };
  const material = shaped(new THREE.MeshStandardMaterial({ metalness: 0 }), uniforms,
    `varying vec4 vLane; uniform sampler2D roadMap, roadBump, besideMap, mirrorMap; uniform mat4 mirrorFrom; uniform float mirrorOn; uniform float time; float pool; float edge; float paint;
     float band(float x, float from, float to) { float w = fwidth(x) + 1e-4; return smoothstep(from - w, from + w, x) * (1.0 - smoothstep(to - w, to + w, x)); }`,
    `float side = vLane.x; float halfWide = vLane.y; float along = vLane.z; float curve = vLane.w;
     vec4 broad = texture2D(noiseMap, vAt.xz * 0.012);
     float fine = texture2D(noiseMap, vAt.xz * 0.11).g;
     vec3 road = twice(roadMap, vAt.xz * 0.31);
     float grey = dot(road, vec3(0.33));
     road = mix(mix(road, vec3(grey), 0.6), vec3(0.11), 0.35) * (0.55 + 0.35 * broad.g);
     float line = side - clamp(curve * 40.0, -1.0, 1.0) * halfWide * 0.5;
     float rubber = exp(-pow(abs(abs(line) - 0.85) * 1.5, 2.0));
     road *= 1.0 - 0.38 * rubber * (0.6 + 0.4 * broad.b);
     float worn = smoothstep(0.15, 0.4, fine + 0.12);
     float reach = abs(side);
     paint = band(reach, halfWide - 0.42, halfWide - 0.27);
     paint = max(paint, band(reach, -1.0, 0.07) * band(fract(along / 12.0) * 12.0, 0.0, 4.0));
     float grid = step(0.0, along) * step(along, 1.6);
     float check = mod(floor(side / 0.4) + floor(along / 0.4), 2.0);
     road = mix(road, vec3(0.62), paint * worn * 0.9);
     road = mix(road, vec3(check * 0.62 + 0.02), grid * 0.9);
     edge = smoothstep(halfWide - 0.02, halfWide + 0.04, reach);
     float isCurb = smoothstep(0.010, 0.013, abs(curve));
     vec3 curb = mix(vec3(0.62, 0.61, 0.58), vec3(0.48, 0.025, 0.02), band(fract(along / 3.0), 0.0, 0.5)) * (0.65 + 0.4 * fine);
     vec3 soil = mix(road * 0.8, twice(besideMap, vAt.xz * 0.27) * vec3(0.5, 0.56, 0.36), smoothstep(0.0, 0.5, reach - halfWide + (fine - 0.5) * 0.7));
     diffuseColor.rgb = mix(road, mix(soil, curb, isCurb), edge);
     pool = wet * smoothstep(0.52, 0.7, broad.r + 0.10 * rubber + (fine - 0.5) * 0.12) * (1.0 - edge);
     diffuseColor.rgb *= mix(1.0, 0.5, wet * (1.0 - 0.6 * paint));
     diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75, 0.79, 0.85), snow * smoothstep(0.35, 0.75, fine * 0.5 + 0.5 * broad.r + edge * 0.5 - rubber * 0.35));`,
    "mix(mix(0.92, 0.6, edge * 0.5), mix(0.3 + 0.12 * fine, 0.04, pool), wet)",
    `bend(normalize(vUp), texture2D(roadBump, vAt.xz * 0.31).xyz * 2.0 - 1.0 + pool * 0.35 * (texture2D(noiseMap, vAt.xz * 0.9 + vec2(time * 0.9, -time * 0.7)).xyz - 0.5), mix(0.8, 0.45, wet) * (1.0 - 0.93 * pool))`,
    { head: "attribute vec4 lane; varying vec4 vLane;\n", main: "vLane = lane;" },
    // Where the road is wet it shows the scene, bent by the water and softer
    // where only a film of it lies.
    `if (mirrorOn > 0.5) {
       vec4 there = mirrorFrom * vec4(vAt, 1.0);
       vec3 lean = inverseTransformDirection(normal, viewMatrix);
       vec2 spot = there.xy / there.w + lean.xz * vec2(0.05, 0.22);
       float away = length(cameraPosition - vAt);
       vec3 shown = textureLod(mirrorMap, clamp(spot, 0.002, 0.998), mix(3.6, 0.8, pool)).rgb;
       radiance = mix(radiance, shown, wet * (1.0 - edge) * (1.0 - smoothstep(45.0, 110.0, away)));
     }`);
  return { material, tick: (time: number) => void (uniforms.time.value = time % 100) };
}

/** The sky as the driver sees it, sharper than the one that gives the light. */
export function skyDome(a: Assets, mood: Mood) {
  const { r, g, b } = a.sky.horizon;
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { map: { value: a.view }, tint: { value: new THREE.Color(mood.tint).multiplyScalar(mood.skyLight) }, low: { value: new THREE.Vector3(r, g, b).multiplyScalar(mood.skyLight) } },
    vertexShader: "varying vec3 way; void main() { way = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform sampler2D map; uniform vec3 tint, low; varying vec3 way;
      void main() {
        vec3 d = normalize(way);
        float up = asin(clamp(d.y, -1.0, 1.0)) * 0.63662;
        vec3 v = pow(textureLod(map, vec2(atan(d.z, d.x) * 0.159155 + 0.5, clamp(1.0 - up, 0.0, 0.998)), 0.0).rgb, vec3(2.2));
        gl_FragColor = vec4(mix(low, v / (1.001 - v) * tint, smoothstep(0.0, 0.05, up)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  a.view.flipY = false;
  a.view.needsUpdate = true;
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(2400, 32, 16), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}

export function waterMaterial(a: Assets, mood: Mood) {
  const uniforms = { ...shared(a, mood), time: { value: 0 } };
  const material = shaped(new THREE.MeshStandardMaterial({ metalness: 0 }), uniforms, "uniform float time;",
    "diffuseColor.rgb = vec3(0.012, 0.05, 0.065);", "0.09",
    `bend(vec3(0.0, 1.0, 0.0), texture2D(noiseMap, vAt.xz * 0.035 + time * 0.012).xyz + texture2D(noiseMap, vAt.zx * 0.09 - time * 0.02).xyz - 1.0, 0.22)`);
  return { material, tick: (time: number) => void (uniforms.time.value = time % 1000) };
}
