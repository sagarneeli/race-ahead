// Turns the downloaded sources in .assets-src into the small files the game loads.
// Sources, licences and links are listed in public/assets/CREDITS.md.
import { Document, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { meshopt } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";
import * as THREE from "three";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";

const FROM = new URL("../../.assets-src/", import.meta.url).pathname;
const TO = new URL("../public/assets/", import.meta.url).pathname;
await mkdir(TO, { recursive: true });
await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready, MeshoptDecoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });

// ---- The car. Its textures carry logos, so none are kept: soft shading is
// baked into vertex colours and each vertex says what it is made of.
const LIGHT = { none: 0, head: 85, tail: 170, signal: 255 };
/** [colour, metal, rough, painted, light] */
function madeOf(material, node) {
  if (/^Paint 1/.test(material)) return [[1, 1, 1], 0.35, 0.34, 1, LIGHT.none];
  if (/^Paint 2/.test(material)) return [[0.035, 0.037, 0.04], 0.2, 0.38, 0, LIGHT.none];
  if (material === "Headlight") return [[0.9, 0.95, 1], 0, 0.2, 0, LIGHT.head];
  if (material === "Brakelight") return [[0.5, 0.01, 0.01], 0, 0.25, 0, LIGHT.tail];
  if (material === "Signallight") return [[0.7, 0.22, 0.01], 0, 0.3, 0, LIGHT.signal];
  if (material === "Rim2") return [[0.72, 0.73, 0.75], 1, 0.3, 0, LIGHT.none];
  if (material === "Rim1") return [[0.2, 0.2, 0.21], 0.9, 0.38, 0, LIGHT.none];
  if (material === "Disc") return [[0.42, 0.42, 0.43], 1, 0.45, 0, LIGHT.none];
  if (material === "Brake") return [[0.6, 0.03, 0.01], 0.1, 0.4, 0, LIGHT.none];
  if (material === "Hardware" || material === "Mirror") return [[0.5, 0.5, 0.52], 1, 0.25, 0, LIGHT.none];
  if (/^Tire/.test(material)) return [[0.028, 0.028, 0.029], 0, 0.8, 0, LIGHT.none];
  if (/^Interior 3/.test(material)) return [[0.2, 0.02, 0.015], 0, 0.6, 0, LIGHT.none];
  return [[0.02, 0.021, 0.023], 0, 0.7, 0, LIGHT.none];
}
const LEFT_OUT = /Wiper|License|Emblem|Pedal|Handle[LR]|SteeringDash|Floormat|Axles|InteriorDoor/;

const source = await io.read(FROM + "car/CarConcept.glb");
const shade = new Map();
async function occlusion(material) {
  const texture = material?.getOcclusionTexture();
  if (!texture) return null;
  if (!shade.has(texture)) shade.set(texture, await sharp(Buffer.from(texture.getImage())).extractChannel(0).raw().toBuffer({ resolveWithObject: true }));
  const { data, info } = shade.get(texture);
  const set = "TEXCOORD_" + material.getOcclusionTextureInfo().getTexCoord();
  return { set, at: (u, v) => data[Math.floor((v - Math.floor(v)) * info.height) * info.width + Math.floor((u - Math.floor(u)) * info.width)] / 255 };
}

/** Everything `keep` accepts, as one mesh. The car faces along x. */
async function gather(keep, place) {
  const out = { position: [], normal: [], color: [], look: [], index: [] };
  for (const node of source.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const world = new THREE.Matrix4().fromArray(node.getWorldMatrix());
    for (const prim of mesh.listPrimitives()) {
      const material = prim.getMaterial();
      const kind = keep(node, material?.getName() ?? "");
      if (!kind) continue;
      const [tint, metal, rough, painted, light] = madeOf(material?.getName() ?? "", node.getName());
      const ao = await occlusion(material);
      const uv = ao && prim.getAttribute(ao.set);
      const [p, n] = [prim.getAttribute("POSITION"), prim.getAttribute("NORMAL")];
      const base = out.position.length / 3;
      const matrix = place(world);
      const turn = new THREE.Matrix3().getNormalMatrix(matrix);
      const v = new THREE.Vector3();
      for (let i = 0; i < p.getCount(); i++) {
        out.position.push(...v.fromArray(p.getElement(i, [])).applyMatrix4(matrix));
        out.normal.push(...v.fromArray(n.getElement(i, [])).applyMatrix3(turn).normalize());
        const s = uv ? 0.35 + 0.65 * ao.at(...uv.getElement(i, [])) : 1;
        out.color.push(...tint.map((c) => c * s));
        out.look.push(metal, rough, painted, light / 255);
      }
      const at = prim.getIndices();
      for (let i = 0; i < (at?.getCount() ?? p.getCount()); i++) out.index.push(base + (at ? at.getScalar(i) : i));
    }
  }
  return out;
}

/** Fewer triangles, spent where the shape needs them. */
function thin(mesh, triangles) {
  const position = new Float32Array(mesh.position);
  const extra = new Float32Array((position.length / 3) * 4);
  for (let i = 0; i < position.length / 3; i++) extra.set([...mesh.normal.slice(i * 3, i * 3 + 3), mesh.look[i * 4 + 2]], i * 4);
  const [index, error] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(mesh.index), position, 3, extra, 4, [0.4, 0.4, 0.4, 1], null, triangles * 3, 0.05, ["Prune"]);
  console.log("  ", mesh.index.length / 3, "->", index.length / 3, "triangles, error", error.toFixed(4));
  const [remap, count] = MeshoptSimplifier.compactMesh(index);
  const pick = (from, size) => {
    const to = new Float32Array(count * size);
    remap.forEach((r, i) => r !== 0xffffffff && to.set(from.slice(i * size, i * size + size), r * size));
    return to;
  };
  return { index, position: pick(mesh.position, 3), normal: pick(mesh.normal, 3), color: pick(mesh.color, 3), look: pick(mesh.look, 4) };
}

const SIZE = 0.93; // 4.4 m long, to match the engine's car
const face = new THREE.Matrix4().set(0, 0, SIZE, 0, 0, SIZE, 0, 0, -SIZE, 0, 0, 0, 0, 0, 0, 1);
const whole = (world) => face.clone().multiply(world);
const inWheel = (n) => { for (let p = n; p; p = p.getParentNode?.()) if (/^Wheel(Front|Rear)[LR]$/.test(p.getName())) return p; return null; };
const hub = source.getRoot().listNodes().find((n) => n.getName() === "WheelFrontL");
const centre = new THREE.Vector3().setFromMatrixPosition(whole(new THREE.Matrix4().fromArray(hub.getWorldMatrix())));
const hubs = source.getRoot().listNodes().filter((n) => /^Wheel(Front|Rear)[LR]$/.test(n.getName())).map((n) => [n.getName(), new THREE.Vector3().setFromMatrixPosition(whole(new THREE.Matrix4().fromArray(n.getWorldMatrix()))).toArray().map((v) => +v.toFixed(3))]);
console.log("wheels", JSON.stringify(hubs));

const isBody = (simple) => (n, m) => {
  if (LEFT_OUT.test(n.getName()) || m === "Glass" || (simple && /^Interior/.test(n.getName()))) return false;
  const wheel = inWheel(n);
  return !wheel || /BrakePad/.test(n.getName());
};
const isGlass = (n, m) => m === "Glass";
const isWheel = (n) => inWheel(n) === hub && !/BrakePad/.test(n.getName());
const atHub = (world) => new THREE.Matrix4().makeTranslation(centre.clone().negate()).multiply(whole(world));

const car = new Document();
const buffer = car.createBuffer();
const scene = car.createScene();
for (const [name, keep, place, near, far] of [["body", isBody, whole, 30000, 7000], ["glass", () => isGlass, whole, 2400, 500], ["wheel", () => isWheel, atHub, 3200, 600]]) {
  for (const [level, triangles] of [["near", near], ["far", far]]) {
    console.log(name, level);
    const mesh = thin(await gather(keep(level === "far"), place), triangles);
    const accessor = (type, array, normalized = false) => car.createAccessor().setType(type).setArray(array).setNormalized(normalized).setBuffer(buffer);
    const bytes = (a) => Uint8Array.from(a, (v) => Math.round(Math.min(1, Math.max(0, v)) * 255));
    const rgba = new Float32Array((mesh.color.length / 3) * 4).map((_, i) => (i % 4 === 3 ? 1 : Math.sqrt(mesh.color[Math.floor(i / 4) * 3 + (i % 4)])));
    const prim = car.createPrimitive().setIndices(accessor("SCALAR", mesh.index)).setAttribute("POSITION", accessor("VEC3", mesh.position)).setAttribute("NORMAL", accessor("VEC3", mesh.normal))
      .setAttribute("_TINT", accessor("VEC4", bytes(rgba), true)).setAttribute("_LOOK", accessor("VEC4", bytes(mesh.look), true));
    scene.addChild(car.createNode(name + "-" + level).setMesh(car.createMesh(name + "-" + level).addPrimitive(prim)));
  }
}
await car.transform(meshopt({ encoder: MeshoptEncoder, level: "high", quantizePosition: 14, quantizeNormal: 10 }));
await io.write(TO + "car.glb", car);

// ---- Ground. Corner shadows are multiplied into the colour.
for (const [id, name, size] of [["asphalt_02", "asphalt", 1024], ["leafy_grass", "grass", 512], ["forrest_ground_01", "forest", 512], ["rock_face_03", "rock", 512]]) {
  const read = (part, channels) => sharp(FROM + `tex/${id}_${part}.jpg`).resize(size, size).toColourspace("srgb").removeAlpha().raw().toBuffer();
  const [color, arm] = [await read("color"), await read("arm")];
  for (let i = 0; i < color.length; i++) color[i] = Math.round(color[i] * Math.sqrt(arm[Math.floor(i / 3) * 3] / 255));
  await sharp(color, { raw: { width: size, height: size, channels: 3 } }).webp({ quality: 72, effort: 6 }).toFile(TO + name + ".webp");
  await sharp(FROM + `tex/${id}_normal.jpg`).resize(size, size).webp({ quality: 74, effort: 6, smartSubsample: true }).toFile(TO + name + "-normal.webp");
}

// ---- Skies. Brightness is squeezed into an ordinary picture and opened up
// again in the game: v = (x / (1 + x)) ^ (1 / 2.2).
const suns = {};
for (const [id, name] of [["kloofendal_48d_partly_cloudy_puresky", "clear"], ["kloppenheim_06_puresky", "dusk"], ["overcast_soil_puresky", "overcast"]]) {
  const file = await readFile(FROM + `sky/${id}.hdr`);
  const { data, width, height } = new HDRLoader().setDataType(THREE.FloatType).parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
  const out = Buffer.alloc(width * height * 3);
  let [best, bx, by, mean] = [0, 0, 0, 0];
  for (let i = 0; i < width * height; i++) {
    const light = data[i * 4] * 0.21 + data[i * 4 + 1] * 0.72 + data[i * 4 + 2] * 0.07;
    if (i < (width * height) / 2) mean += light;
    if (light > best) [best, bx, by] = [light, i % width, Math.floor(i / width)];
    for (let k = 0; k < 3; k++) { const x = data[i * 4 + k]; out[i * 3 + k] = Math.round(255 * Math.min(0.985, (x / (1 + x)) ** (1 / 2.2))); }
  }
  suns[name] = { u: +(bx / width).toFixed(4), v: +(by / height).toFixed(4), peak: Math.round(best), mean: +(mean / (width * height / 2)).toFixed(3) };
  await sharp(out, { raw: { width, height, channels: 3 } }).webp({ quality: 88, effort: 6, smartSubsample: true }).toFile(TO + "sky-" + name + ".webp");
}
console.log("suns", JSON.stringify(suns));

// What the driver sees of the same skies: sharper, and only above the horizon.
for (const [id, name] of [["kloofendal_48d_partly_cloudy_puresky", "clear"], ["kloppenheim_06_puresky", "dusk"], ["overcast_soil_puresky", "overcast"]]) {
  const file = await readFile(FROM + `sky4k/${id}.hdr`);
  const { data, width, height } = new HDRLoader().setDataType(THREE.FloatType).parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
  const rows = height / 2;
  const out = Buffer.alloc(width * rows * 3);
  for (let i = 0; i < width * rows; i++) for (let k = 0; k < 3; k++) { const x = data[i * 4 + k]; out[i * 3 + k] = Math.round(255 * Math.min(0.985, (x / (1 + x)) ** (1 / 2.2))); }
  const { size } = await sharp(out, { raw: { width, height: rows, channels: 3 } }).webp({ quality: 84, effort: 6, smartSubsample: true }).toFile(TO + "view-" + name + ".webp");
  console.log("view", name, width, rows, Math.round(size / 1000) + " kB");
}
await writeFile(TO + "CREDITS.md", `# Credits

- Car: "Car Concept" by Eric Chadwick, © 2024 Darmstadt Graphics Group GmbH, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). From [glTF Sample Assets](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept). Changed: logos and textures removed, geometry simplified, colours replaced.
- Ground: [Asphalt 02](https://polyhaven.com/a/asphalt_02), [Leafy Grass](https://polyhaven.com/a/leafy_grass), [Forrest Ground 01](https://polyhaven.com/a/forrest_ground_01) and [Rock Face 03](https://polyhaven.com/a/rock_face_03) from Poly Haven, CC0.
- Skies: [Kloofendal 48d Partly Cloudy](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky), [Kloppenheim 06](https://polyhaven.com/a/kloppenheim_06_puresky) and [Overcast Soil](https://polyhaven.com/a/overcast_soil_puresky) from Poly Haven, CC0.
- Plants: [Fir Sapling Medium](https://polyhaven.com/a/fir_sapling_medium), [Tree Small 02](https://polyhaven.com/a/tree_small_02), [Grass Medium 01](https://polyhaven.com/a/grass_medium_01) and [Shrub 02](https://polyhaven.com/a/shrub_02) from Poly Haven, CC0. Changed: turned into pictures and light meshes (scripts/plants.mjs).
`);
