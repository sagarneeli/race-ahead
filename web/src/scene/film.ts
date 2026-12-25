import * as THREE from "three";

/** The last step of every picture, like the lens and film of a camera: glow
 *  round bright things, blur at the edges at speed, darker corners. */
export class Film {
  readonly target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private scene = new THREE.Scene();
  private uniforms: { map: { value: THREE.Texture }; glow: { value: number }; rush: { value: number }; time: { value: number } };

  constructor(glow: number) {
    this.uniforms = { map: { value: this.target.texture }, glow: { value: glow }, rush: { value: 0 }, time: { value: 0 } };
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, depthTest: false, depthWrite: false,
      vertexShader: "varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: `uniform sampler2D map; uniform float glow, rush, time; varying vec2 at;
        // Four soft samples hide the squares of a small copy.
        vec3 soft(float level) {
          vec2 s = 0.75 * exp2(level) / vec2(textureSize(map, 0));
          return 0.25 * (textureLod(map, at + s, level).rgb + textureLod(map, at - s, level).rgb + textureLod(map, at + vec2(s.x, -s.y), level).rgb + textureLod(map, at + vec2(-s.x, s.y), level).rgb);
        }
        void main() {
          vec2 out_ = at - vec2(0.5, 0.52);
          float edge = dot(out_, out_);
          vec3 c = textureLod(map, at, 0.0).rgb;
          // The driver's own car, low in the middle, stays sharp.
          float reach = rush * smoothstep(0.06, 0.45, edge) * smoothstep(0.8, 1.5, length((at - vec2(0.5, 0.3)) * vec2(3.6, 3.4)));
          if (reach > 0.002) {
            float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
            for (int i = 1; i < 7; i++) c += textureLod(map, at - out_ * reach * (float(i) + grain - 0.5) / 6.0, 1.0).rgb;
            c /= 7.0;
          }
          vec3 halo = min(soft(3.0), 12.0) * 0.4 + min(soft(4.5), 12.0) * 0.35 + min(soft(6.0), 12.0) * 0.25;
          c = mix(c, halo, glow);
          c *= 1.0 - 0.55 * edge;
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          // A little noise keeps smooth skies from showing steps.
          gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy + time, vec2(39.346, 11.135))) * 24634.6345) - 0.5) / 160.0;
        }`,
    });
    this.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
  }

  draw(renderer: THREE.WebGLRenderer, rush: number, time: number) {
    this.uniforms.rush.value = rush;
    this.uniforms.time.value = time % 61;
    renderer.setRenderTarget(null);
    renderer.render(this.scene, this.camera);
  }
}

/** What a wet road shows: the scene again, from under the ground. */
export class Mirror {
  readonly target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  readonly uniforms = { mirrorMap: { value: this.target.texture as THREE.Texture | null }, mirrorFrom: { value: new THREE.Matrix4() }, mirrorOn: { value: 0 } };
  private camera = new THREE.PerspectiveCamera();
  private plane = new THREE.Plane();
  private flip = new THREE.Matrix4();
  private up = new THREE.Vector3();
  private foot = new THREE.Vector3();

  draw(renderer: THREE.WebGLRenderer, scene: THREE.Scene, eye: THREE.PerspectiveCamera, road: { x: number; y: number; z: number; slope: number; heading: number }, hidden: THREE.Object3D[]) {
    this.up.set(-road.slope * Math.cos(road.heading), 1, -road.slope * Math.sin(road.heading)).normalize();
    this.plane.setFromNormalAndCoplanarPoint(this.up, this.foot.set(road.x, road.y + 0.02, road.z));
    const { x, y, z } = this.up;
    const d = this.plane.constant;
    this.flip.set(1 - 2 * x * x, -2 * x * y, -2 * x * z, -2 * x * d, -2 * x * y, 1 - 2 * y * y, -2 * y * z, -2 * y * d, -2 * x * z, -2 * y * z, 1 - 2 * z * z, -2 * z * d, 0, 0, 0, 1);
    // Mirroring twice, once in the camera's own sideways direction, keeps
    // triangles facing the right way.
    this.camera.matrixAutoUpdate = false;
    this.camera.matrix.copy(eye.matrixWorld).premultiply(this.flip).multiply(new THREE.Matrix4().makeScale(-1, 1, 1));
    this.camera.matrixWorld.copy(this.camera.matrix);
    this.camera.matrixWorldInverse.copy(this.camera.matrix).invert();
    this.camera.projectionMatrix.copy(eye.projectionMatrix);
    this.camera.projectionMatrixInverse.copy(eye.projectionMatrixInverse);
    this.camera.layers.mask = eye.layers.mask;
    this.uniforms.mirrorFrom.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(this.camera.projectionMatrix).multiply(this.camera.matrixWorldInverse);
    const seen = hidden.map((o) => o.visible);
    for (const o of hidden) o.visible = false;
    // The road must not read the picture while it is being made.
    this.uniforms.mirrorMap.value = null;
    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target);
    renderer.render(scene, this.camera);
    this.uniforms.mirrorMap.value = this.target.texture;
    renderer.shadowMap.autoUpdate = shadows;
    hidden.forEach((o, i) => (o.visible = seen[i]));
  }
}
