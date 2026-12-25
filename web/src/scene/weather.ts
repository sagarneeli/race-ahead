import * as THREE from "three";

const BOX = 44;

/** Rain or snow in a box that moves with the camera. The graphics chip moves
 *  each drop, so it costs almost no time. */
export function falling(kind: "rain" | "snow", count = 2600) {
  const rain = kind === "rain";
  const position = new Float32Array(count * 6);
  for (let i = 0; i < count; i++) {
    const [x, y, z] = [Math.random() * BOX, Math.random() * BOX, Math.random() * BOX];
    position.set([x, y, z, x, y + (rain ? 0.9 : 0.12), z], i * 6);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  const end = new Float32Array(count * 2).map((_, i) => i % 2);
  geometry.setAttribute("end", new THREE.BufferAttribute(end, 1));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { time: { value: 0 }, eye: { value: new THREE.Vector3() }, lean: { value: new THREE.Vector3() } },
    vertexShader: `
      uniform float time; uniform vec3 eye; uniform vec3 lean; attribute float end;
      const float B = ${BOX.toFixed(1)};
      void main() {
        vec3 p = position;
        float tail = end * ${rain ? "0.9" : "0.12"};
        p.y -= tail;
        p.y -= time * ${rain ? "26.0" : "3.5"};
        p = mod(p - eye, B) - B * 0.5 + eye;
        p.y += tail;
        p -= lean * end;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `void main() { gl_FragColor = vec4(${rain ? "0.86, 0.92, 0.98, 0.34" : "1.0, 1.0, 1.0, 0.9"}); }`,
  });
  const mesh = new THREE.LineSegments(geometry, material);
  mesh.frustumCulled = false;
  return {
    mesh,
    show: (part: number) => geometry.setDrawRange(0, Math.round(count * part) * 2),
    draw(time: number, camera: THREE.Vector3, velocity: THREE.Vector3) {
      material.uniforms.time.value = time % 1000;
      material.uniforms.eye.value.copy(camera);
      material.uniforms.lean.value.copy(velocity).multiplyScalar(rain ? 0.02 : 0.005);
    },
  };
}
