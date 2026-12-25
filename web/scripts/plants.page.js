// Runs in a browser, started by plants.mjs. Turns plants of millions of
// triangles into a few flat pictures of their leaves.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const FINE = 4; // pictures are made this many times larger, then shrunk
const renderer = new THREE.WebGLRenderer();
const material = new THREE.ShaderMaterial({
  side: THREE.DoubleSide,
  uniforms: { map: { value: null }, gain: { value: new THREE.Vector3(1, 1, 1) } },
  vertexShader: "attribute float shade; varying vec2 at; varying float s; void main() { at = uv; s = shade; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  // The sources are black round each leaf.
  fragmentShader: `uniform sampler2D map; uniform vec3 gain; varying vec2 at; varying float s;
    void main() { vec3 c = texture2D(map, at).rgb; if (max(c.r, c.g) < 0.012) discard;
      gl_FragColor = vec4(pow(min(c * gain * s, 1.0), vec3(1.0 / 2.2)), 1.0); }`,
});

const random = ((a) => () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; })(7);

async function load(url) {
  const { scene } = await new GLTFLoader().loadAsync(url);
  scene.updateMatrixWorld(true);
  const parts = [];
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry;
    const p = g.attributes.position;
    const position = new Float32Array(p.count * 3);
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).toArray(position, i * 3);
    parts.push({ name: o.material.name, node: o.parent.name + " " + o.name, map: o.material.map, position, uv: g.attributes.uv.array.slice(), index: Uint32Array.from(g.index.array) });
  });
  return parts;
}

/** Numbers the separate leaves of a part. */
function pieces(part) {
  const n = part.position.length / 3;
  const up = new Int32Array(n).map((_, i) => i);
  const top = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let i = 0; i < part.index.length; i += 3) { up[top(part.index[i + 1])] = top(part.index[i]); up[top(part.index[i + 2])] = top(part.index[i]); }
  const number = new Map();
  const of = new Int32Array(n);
  const middle = [];
  for (let i = 0; i < n; i++) {
    const t = top(i);
    if (!number.has(t)) { number.set(t, middle.length); middle.push([0, 0, 0, 0]); }
    const m = middle[(of[i] = number.get(t))];
    for (let k = 0; k < 3; k++) m[k] += part.position[i * 3 + k];
    m[3]++;
  }
  return { of, middle: middle.map((m) => [m[0] / m[3], m[1] / m[3], m[2] / m[3]]) };
}

function meshOf(part, shade) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(part.position, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(part.uv, 2));
  g.setAttribute("shade", new THREE.BufferAttribute(shade ?? new Float32Array(part.position.length / 3).fill(0.75), 1));
  g.setIndex(new THREE.BufferAttribute(part.index, 1));
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false;
  mesh.onBeforeRender = () => { material.uniforms.map.value = part.map; material.uniformsNeedUpdate = true; };
  return mesh;
}

/** A picture whose parts are drawn by `draw(tile)`, as ordinary pixels. */
function picture(width, height, draw) {
  const target = new THREE.WebGLRenderTarget(width * FINE, height * FINE);
  renderer.setRenderTarget(target);
  renderer.setClearColor(0, 0);
  renderer.clear();
  renderer.autoClear = false;
  target.scissorTest = true;
  draw((scene, camera, x, y, w, h) => {
    // y counts down from the top of the picture.
    target.viewport.set(x * FINE, (height - y - h) * FINE, w * FINE, h * FINE);
    target.scissor.copy(target.viewport);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
  });
  const big = new Uint8Array(width * height * FINE * FINE * 4);
  renderer.readRenderTargetPixels(target, 0, 0, width * FINE, height * FINE, big);
  renderer.setRenderTarget(null);
  target.dispose();
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const sum = [0, 0, 0, 0];
    for (let j = 0; j < FINE; j++) for (let i = 0; i < FINE; i++) {
      const at = (((height - 1 - y) * FINE + j) * width * FINE + x * FINE + i) * 4;
      if (big[at + 3]) for (let k = 0; k < 4; k++) sum[k] += big[at + k];
    }
    const seen = sum[3] / 255;
    for (let k = 0; k < 3; k++) out[(y * width + x) * 4 + k] = seen ? sum[k] / seen : 0;
    out[(y * width + x) * 4 + 3] = sum[3] / (FINE * FINE);
  }
  // Colour spreads into the clear parts, so that edges do not turn black.
  const known = Uint8Array.from({ length: width * height }, (_, i) => (out[i * 4 + 3] ? 1 : 0));
  for (let pass = 0; pass < 10; pass++) {
    const was = known.slice();
    for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      if (was[i]) continue;
      const near = [i - 1, i + 1, i - width, i + width].filter((j) => was[j]);
      if (!near.length) continue;
      for (let k = 0; k < 3; k++) out[i * 4 + k] = near.reduce((a, j) => a + out[j * 4 + k], 0) / near.length;
      known[i] = 1;
    }
  }
  return { width, height, data: base64(out) };
}

function base64(a) {
  const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let s = "";
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
}

/** The colour of the bark at every corner of its mesh. */
function barkColors(part) {
  const size = 64;
  const g = Object.assign(document.createElement("canvas"), { width: size, height: size }).getContext("2d");
  g.drawImage(part.map.image, 0, 0, size, size);
  const { data } = g.getImageData(0, 0, size, size);
  const out = new Float32Array(part.position.length);
  for (let i = 0; i < out.length / 3; i++) {
    const [u, v] = [0, 1].map((k) => { const t = part.uv[i * 2 + k]; return Math.min(size - 1, Math.floor((t - Math.floor(t)) * size)); });
    for (let k = 0; k < 3; k++) out[i * 3 + k] = (data[(v * size + u) * 4 + k] / 255) ** 2.2;
  }
  return out;
}

globalThis.tree = async ({ url, node, leaves, bark, scale, gain, clumps, across, tile }) => {
  const parts = (await load(url)).filter((p) => !node || p.node.includes(node));
  const leaf = parts.find((p) => p.name === leaves);
  const wood = parts.filter((p) => bark.includes(p.name));
  const box = new THREE.Box3();
  for (let i = 0; i < leaf.position.length; i += 3) box.expandByPoint(new THREE.Vector3().fromArray(leaf.position, i));
  const [cx, cz] = [(box.min.x + box.max.x) / 2, (box.min.z + box.max.z) / 2];
  for (const p of [leaf, ...wood]) for (let i = 0; i < p.position.length; i += 3) {
    p.position[i] = (p.position[i] - cx) * scale;
    p.position[i + 1] *= scale;
    p.position[i + 2] = (p.position[i + 2] - cz) * scale;
  }
  const { of, middle } = pieces(leaf);
  const [low, high] = [box.min.y * scale, box.max.y * scale];
  const wide = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) * scale / 2;
  // Leaves deep inside the crown see less of the sky.
  const reach = (y) => { let most = 0.3; for (const m of middle) if (Math.abs(m[1] - y) < 0.5) most = Math.max(most, Math.hypot(m[0], m[2])); return most; };
  const reaches = Array.from({ length: 40 }, (_, i) => reach(low + ((high - low) * i) / 39));
  const light = middle.map((m) => {
    const t = (m[1] - low) / (high - low);
    const out = Math.hypot(m[0], m[2]) / reaches[Math.max(0, Math.min(39, Math.round(t * 39)))];
    return (0.42 + 0.58 * Math.min(1, out) ** 1.2) * (0.72 + 0.28 * t);
  });
  const shade = new Float32Array(of.length).map((_, i) => light[of[i]]);

  // Leaves that are close together form a clump.
  let centres = Array.from({ length: clumps }, () => middle[Math.floor(random() * middle.length)].slice());
  let mine = new Int32Array(middle.length);
  for (let round = 0; round < 14; round++) {
    const sums = centres.map(() => [0, 0, 0, 0]);
    middle.forEach((m, i) => {
      let least = Infinity;
      centres.forEach((c, k) => { const d = (m[0] - c[0]) ** 2 + ((m[1] - c[1]) * 1.4) ** 2 + (m[2] - c[2]) ** 2; if (d < least) { least = d; mine[i] = k; } });
      for (let k = 0; k < 3; k++) sums[mine[i]][k] += m[k];
      sums[mine[i]][3]++;
    });
    centres = sums.map((s, k) => (s[3] ? s.slice(0, 3).map((v) => v / s[3]) : centres[k]));
  }
  const lists = centres.map(() => []);
  for (let i = 0; i < leaf.index.length; i += 3) lists[mine[of[leaf.index[i]]]].push(leaf.index[i], leaf.index[i + 1], leaf.index[i + 2]);

  material.uniforms.gain.value.fromArray(gain);
  const cards = { position: [], normal: [], uv: [], index: [] };
  const size = across * tile;
  const rows = Math.ceil((clumps * 2) / across);
  const near = picture(size, rows * tile, (tileOf) => {
    let n = 0;
    centres.forEach((c, k) => {
      const list = lists[k];
      if (!list.length) return;
      const mesh = meshOf({ ...leaf, index: Uint32Array.from(list) }, shade);
      const scene = new THREE.Scene().add(mesh);
      const away = new THREE.Vector3(c[0], 0, c[2]);
      if (away.length() < 0.25) away.set(random() - 0.5, 0, random() - 0.5);
      away.normalize();
      const side = new THREE.Vector3(-away.z, 0, away.x);
      const lean = (k % 2 ? 1 : -1) * (0.5 + random() * 0.4);
      // One card runs along the branch, the other faces outwards.
      for (const facing of [side.clone().multiplyScalar(Math.cos(lean)).add(new THREE.Vector3(0, Math.sin(lean), 0)), away.clone().multiplyScalar(0.82).add(new THREE.Vector3(0, 0.57, 0))]) {
        facing.normalize();
        const right = new THREE.Vector3(0, 1, 0).cross(facing).normalize();
        const up = facing.clone().cross(right);
        const [a, b] = [[Infinity, Infinity, 0], [-Infinity, -Infinity, 0]];
        const v = new THREE.Vector3();
        let deep = 0;
        for (const i of list) {
          v.fromArray(leaf.position, i * 3);
          const [x, y] = [v.dot(right), v.dot(up)];
          deep += v.dot(facing) / list.length;
          a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y); b[0] = Math.max(b[0], x); b[1] = Math.max(b[1], y);
        }
        const camera = new THREE.OrthographicCamera(a[0], b[0], b[1], a[1], 0, 200);
        camera.matrixAutoUpdate = false;
        camera.matrix.makeBasis(right, up, facing).setPosition(facing.clone().multiplyScalar(100));
        camera.matrixWorld.copy(camera.matrix);
        camera.updateMatrixWorld(true);
        const [x, y] = [(n % across) * tile, Math.floor(n / across) * tile];
        // A clear border keeps tiles from leaking into each other.
        tileOf(scene, camera, x + 2, y + 2, tile - 4, tile - 4);
        const base = cards.position.length / 3;
        for (const [s, t] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          const p = right.clone().multiplyScalar(a[0] + (b[0] - a[0]) * s).addScaledVector(up, a[1] + (b[1] - a[1]) * t).addScaledVector(facing, deep);
          cards.position.push(...p.toArray());
          const out = new THREE.Vector3(p.x, (p.y - low) * 0.35, p.z).normalize().multiplyScalar(0.8).add(new THREE.Vector3(0, 0.7, 0)).normalize();
          cards.normal.push(...out.toArray());
          cards.uv.push((x + 2 + (tile - 4) * s) / size, (y + 2 + (tile - 4) * (1 - t)) / (rows * tile));
        }
        cards.index.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
        n++;
      }
      mesh.geometry.dispose();
    });
  });
  const whole = new THREE.Scene().add(meshOf(leaf, shade), ...wood.map((w) => meshOf(w)));
  const far = picture(512, 512, (tileOf) => [0, 1].forEach((k) => {
    const camera = new THREE.OrthographicCamera(-wide, wide, high, 0, 0, 200);
    camera.position.set(k ? 100 : 0, 0, k ? 0 : 100);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    tileOf(whole, camera, k * 256 + 2, 1, 252, 510);
  }));
  return { near, far, wide, high, cards, wood: wood.map((w) => ({ position: base64(w.position), index: base64(w.index), color: base64(barkColors(w)) })) };
};

/** Side views of small plants: [node names, how many, width, height in metres]. */
globalThis.small = async ({ url, gain, views, width, height }) => {
  const parts = await load(url);
  material.uniforms.gain.value.fromArray(gain);
  return picture(width, height, (tileOf) => {
    for (const { names, count, wide, tall, grow, x, y, w, h } of views) {
      const scene = new THREE.Scene();
      for (let i = 0; i < count; i++) {
        const name = names[Math.floor(random() * names.length)];
        const part = parts.find((p) => p.node.includes(name));
        const lowest = part.position.reduce((m, v, k) => (k % 3 === 1 ? Math.min(m, v) : m), Infinity);
        const tallest = part.position.reduce((m, v, k) => (k % 3 === 1 ? Math.max(m, v) : m), -Infinity);
        const mesh = meshOf(part, Float32Array.from({ length: part.position.length / 3 }, (_, k) => 0.45 + 0.55 * Math.min(1, (part.position[k * 3 + 1] - lowest) / (tallest - lowest) * 1.3)));
        mesh.geometry.computeBoundingBox();
        const c = mesh.geometry.boundingBox.getCenter(new THREE.Vector3());
        mesh.geometry.translate(-c.x, 0, -c.z);
        const s = grow * (0.75 + random() * 0.5);
        mesh.scale.setScalar(s);
        mesh.rotation.y = random() * 6.3;
        mesh.position.set(count > 1 ? (((i + 0.5) / count) * 2 - 1) * (wide / 2 - 0.2 * grow) : 0, 0.01, (random() - 0.5) * 0.3);
        scene.add(mesh);
      }
      const camera = new THREE.OrthographicCamera(-wide / 2, wide / 2, tall, 0, 0, 50);
      camera.position.set(0, 0, 20);
      tileOf(scene, camera, x, y, w, h);
    }
  });
};
globalThis.ready = true;
