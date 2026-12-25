import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { drawn } from "./assets";

type Look = { color: [number, number, number]; metal?: number; rough?: number; painted?: boolean; light?: number };
const CARBON: Look = { color: [0.03, 0.031, 0.034], metal: 0, rough: 0.62 };
const PAINT: Look = { color: [1, 1, 1], metal: 0.35, rough: 0.34, painted: true };
const STEEL: Look = { color: [0.62, 0.6, 0.57], metal: 1, rough: 0.22 };

/** Gives a shape the numbers that the car's material reads from each vertex. */
function made(g: THREE.BufferGeometry, { color, metal = 0, rough = 0.7, painted = false, light = 0 }: Look) {
  const flat = g.index ? g.toNonIndexed() : g;
  flat.deleteAttribute("uv");
  const n = flat.attributes.position.count;
  const fill = (v: number[]) => new THREE.BufferAttribute(Float32Array.from({ length: n * 4 }, (_, i) => v[i % 4]), 4);
  return flat.setAttribute("tint", fill([...color.map(Math.sqrt), 1])).setAttribute("look", fill([metal, rough, painted ? 1 : 0, light]));
}
const box = (x: number, y: number, z: number, long: number, tall: number, wide: number, look: Look, lean = 0) =>
  made(new THREE.BoxGeometry(long, tall, wide).rotateZ(lean).translate(x, y, z), look);

/** Racing parts that the road car does not have: forward is x, up is y. */
export function kit() {
  const parts = [
    // Splitter, skirts and the floor of the diffuser.
    box(2.02, 0.1, 0, 0.36, 0.022, 1.56, CARBON),
    ...[-1, 1].map((s) => box(0.05, 0.12, s * 1.0, 2.0, 0.05, 0.07, CARBON)),
    box(-1.68, 0.17, 0, 0.42, 0.02, 1.5, CARBON, -0.42),
    ...[-0.66, -0.4, -0.14, 0.14, 0.4, 0.66].map((z) => box(-1.7, 0.2, z, 0.32, 0.13, 0.016, CARBON)),
    // The rain light, which burns with the tail lights.
    box(-1.9, 0.25, 0, 0.03, 0.07, 0.13, { color: [0.5, 0.01, 0.01], rough: 0.25, light: 170 / 255 }),
  ];
  for (const z of [-0.5, 0.5]) {
    parts.push(made(new THREE.CylinderGeometry(0.066, 0.06, 0.2, 20, 1, true).rotateZ(Math.PI / 2).translate(-1.8, 0.3, z), STEEL));
    parts.push(made(new THREE.TorusGeometry(0.063, 0.007, 6, 20).rotateY(Math.PI / 2).translate(-1.9, 0.3, z), STEEL));
    parts.push(made(new THREE.CircleGeometry(0.062, 20).rotateY(-Math.PI / 2).translate(-1.86, 0.3, z), { color: [0.004, 0.004, 0.004], rough: 1 }));
  }
  return mergeGeometries(parts);
}

/** A rear wing on two arms. */
export function wing() {
  const side = new THREE.Shape();
  side.moveTo(0.16, 0.0);
  side.quadraticCurveTo(0.1, 0.034, -0.02, 0.04);
  side.quadraticCurveTo(-0.12, 0.05, -0.16, 0.075);
  side.lineTo(-0.16, 0.068);
  side.quadraticCurveTo(-0.08, 0.012, 0.16, 0.0);
  const blade = new THREE.ExtrudeGeometry(side, { depth: 1.72, bevelEnabled: false, curveSegments: 6 }).translate(-1.68, 1.17, -0.86);
  return mergeGeometries([
    made(blade, CARBON),
    box(-1.845, 1.255, 0, 0.012, 0.035, 1.72, PAINT),
    ...[-1, 1].flatMap((s) => [box(-1.69, 1.17, s * 0.865, 0.4, 0.2, 0.014, PAINT), box(-1.58, 1.04, s * 0.4, 0.07, 0.34, 0.018, CARBON, 0.4)]),
  ]);
}

export const NUMBERS = [7, 23, 41, 88, 12, 5];

/** Race numbers in a row, with the name of the game under them. */
export function stickers() {
  return drawn(1024, 512, (g) => {
    g.fillStyle = "#fff";
    g.textAlign = "center";
    g.textBaseline = "middle";
    NUMBERS.forEach((n, i) => {
      g.font = "italic 800 190px 'Saira Variable', sans-serif";
      g.fillText(String(n), 85 + i * 170, 136, 158);
    });
    g.font = "800 150px 'Saira Variable', sans-serif";
    g.fillText("RACE AHEAD", 512, 392, 1000);
  });
}

/** Paint, stripes, stickers, gaps between panels and the light bar, worked out
 *  for each pixel from where it is on the car. */
export const PAINTWORK = {
  head: `uniform sampler2D stickers; varying vec3 vSpot; varying vec3 vFace; varying vec2 vBadge;
    float inside(float d) { float w = fwidth(d) + 1e-5; return 1.0 - smoothstep(-w, w, d); }
    float sticker(vec2 at, vec2 from, vec2 size) {
      vec2 on = step(abs(at - 0.5), vec2(0.5));
      return texture2D(stickers, from + at * size).a * on.x * on.y;
    }
    float bar;\n`,
  color: `
    vec3 face = normalize(vFace);
    float rear = smoothstep(0.35, 0.6, -face.x) * step(vSpot.x, -1.2);
    float flank = smoothstep(0.45, 0.7, abs(face.z)) * (1.0 - rear);
    float top = smoothstep(0.5, 0.75, face.y);
    float mid = abs(vSpot.z);
    float kind = vBadge.y;
    float second = 0.0;
    if (kind < 0.5) second = inside(abs(mid - 0.17) - 0.1) * (1.0 - flank);
    else if (kind < 1.5) second = inside(vSpot.y - 0.47 - 0.13 * vSpot.x) * (1.0 - top);
    else if (kind < 2.5) second = max(inside(abs(vSpot.z - 0.42) - 0.15), inside(abs(vSpot.z - 0.64) - 0.025)) * (1.0 - flank);
    else second = inside(vSpot.x + 0.75 - 0.9 * (vSpot.y - 0.5));
    second *= 1.0 - rear * inside(abs(vSpot.y - 0.632) - 0.085);
    float light = dot(vPaint.rgb, vec3(0.3, 0.6, 0.1));
    vec3 other = light > 0.25 ? vec3(0.012, 0.013, 0.016) : vec3(0.72, 0.73, 0.74);
    vec3 skin = mix(vPaint.rgb, other, second);
    // The number on both doors and on the roof, the name across the back.
    vec2 cell = vec2(0.166, 0.5);
    vec2 from = vec2(vBadge.x * 0.166, 0.5);
    float ink = sticker(vec2((vSpot.x * sign(vSpot.z) + 0.05 * sign(vSpot.z)) / 0.5 + 0.5, (vSpot.y - 0.4) / 0.5), from, cell) * flank;
    float roof = sticker(vec2(vSpot.z / 0.62 + 0.5, (vSpot.x + 0.5) / 0.62), from, cell) * top * step(0.98, vSpot.y);
    float name = sticker(vec2(vSpot.z / 0.8 + 0.5, (vSpot.y - 0.565) / 0.135), vec2(0.0, 0.06), vec2(1.0, 0.35)) * rear;
    float tone = dot(skin, vec3(0.3, 0.6, 0.1)) > 0.25 ? 0.012 : 0.8;
    skin = mix(skin, vec3(tone), max(ink, name));
    // Gaps between panels, and a dark grille under the back.
    float gap = rear * max(inside(abs(vSpot.y - 0.52) - 0.004) * step(mid, 0.8), inside(abs(mid - 0.8) - 0.004) * step(0.52, vSpot.y));
    gap = max(gap, top * step(0.7, vSpot.x) * inside(abs(mid - 0.62) - 0.003) * step(vSpot.x, 1.75));
    float grille = rear * inside(max(mid - 0.62, abs(vSpot.y - 0.43) - 0.045));
    vec2 net = fract(vec2(vSpot.z + vSpot.y, vSpot.z - vSpot.y) * 32.0) - 0.5;
    skin *= 1.0 - 0.85 * gap;
    skin = mix(skin, vec3(0.006 + 0.035 * step(0.32, max(abs(net.x), abs(net.y)))), grille);
    diffuseColor.rgb = vTint * mix(vec3(1.0), skin, vLook.b);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8), roof * (1.0 - vLook.b));
    bar = rear * vLook.b * inside(abs(vSpot.y - 0.785) - 0.011) * step(mid, 0.74);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.25, 0.004, 0.004), bar);`,
  // Flakes of metal in the paint, seen only from close by.
  flakes: `{
    vec3 cell = floor(vSpot * 420.0);
    vec3 flake = fract(sin(vec3(dot(cell, vec3(12.99, 78.23, 37.72)), dot(cell, vec3(39.35, 11.14, 83.16)), dot(cell, vec3(73.16, 52.24, 9.15)))) * 43758.55) - 0.5;
    normal = normalize(normal + flake * 0.16 * vLook.b * (1.0 - smoothstep(0.3, 1.4, length(fwidth(vSpot)) * 420.0)));
  }`,
};
