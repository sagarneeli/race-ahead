import * as THREE from "three";
import { CAR, type Race, trackPoints } from "../engine/game";
import { type Assets, loadAssets } from "./assets";
import { Cars } from "./cars";
import { Film, Mirror } from "./film";
import { Flames } from "./flame";
import { carColors, COLORS } from "./colors";
import { DrivingLine } from "./line";
import { type Mood, moodOf, readCode, type Time } from "./mood";
import { QUALITY, sharpness } from "./quality";
import { readPoints, type RoadPoint } from "./points";
import { road, WALL } from "./road";
import { Grass, horizon, land, rocks, Trees } from "./scenery";
import { asphaltMaterial, groundMaterial, skyDome, waterMaterial } from "./surface";
import { falling, Glow, Spray } from "./weather";

/** Trees and rocks stand in the same places in every race on a track. */
const SEED = 7;

export class Scene {
  readonly renderer: THREE.WebGLRenderer;
  /** True on the start screen, where the camera circles the car. */
  showing = true;
  /** Whether the driver wants the driving line. */
  lineOn = true;
  private line!: DrivingLine;
  private points: RoadPoint[];
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(58, 1, 0.25, 2600);
  private cars: Cars;
  private ghost: Cars;
  private guided = -1;
  private drops: ReturnType<typeof falling> | undefined;
  private trees: Trees;
  private grass: Grass;
  private spray: Spray;
  private glow: Glow;
  private flames: Flames;
  private film: Film;
  private mirror = new Mirror();
  private wet: boolean;
  /** Things that a wet road does not show: the ground itself, and what flies. */
  private unseen: THREE.Object3D[] = [];
  private filmOn = true;
  private dome: THREE.Mesh;
  private boost = 0;
  private still = matchMedia("(prefers-reduced-motion: reduce)");
  /** How much the view shakes, smears and leans in this picture. */
  readonly motion = { shake: 0, blur: 0, tilt: 0 };
  private sun: THREE.DirectionalLight;
  private beam = new THREE.SpotLight("#fff0d8", 0, 95, 0.42, 0.75, 0.7);
  private sunAt: THREE.Vector3;
  private ticks: ((time: number) => void)[] = [];
  private look = new THREE.Vector3();
  private ahead = new THREE.Vector3();
  private heading: number | undefined;
  private lastTime = 0;
  private swing = 0;

  /** Asks for the race again once the files are here: another car may have been chosen meanwhile. */
  static async load(canvas: HTMLCanvasElement, race: () => Race, time?: Time) {
    const mood = moodOf(race().setup.code, time);
    const assets = await loadAssets(mood);
    await new Promise((next) => setTimeout(next));
    return new Scene(canvas, race(), mood, assets);
  }

  private constructor(private canvas: HTMLCanvasElement, private race: Race, mood: Mood, private assets: Assets) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = mood.exposure;
    this.renderer.info.autoReset = false;
    this.film = new Film(mood.lamps ? 0.09 : 0.05);
    this.wet = mood.wet === 1;

    const { place } = readCode(race.setup.code);
    const seed = SEED;
    const far = assets.sky.horizon.clone().multiplyScalar(mood.skyLight);
    this.scene.environment = assets.sky.map;
    this.scene.add((this.dome = skyDome(assets, mood)));
    this.scene.environmentIntensity = mood.skyLight * mood.fill;
    this.scene.fog = new THREE.FogExp2(far, mood.haze);
    this.sun = new THREE.DirectionalLight(mood.sun.color, mood.sun.power);
    this.sunAt = assets.sky.sun.clone().setY(Math.max(0.3, assets.sky.sun.y)).normalize().multiplyScalar(130);
    this.beam.intensity = mood.lamps * (mood.fill > 1 ? 60 : 32);
    this.scene.add(this.sun, this.sun.target, this.beam, this.beam.target);

    const points = (this.points = readPoints(trackPoints(race.setup.code)));
    const soil = groundMaterial(assets, mood, place);
    const asphalt = asphaltMaterial(assets, mood, place, this.mirror.uniforms);
    const ground = land(points, place, soil, seed);
    this.trees = new Trees(assets, ground, place, mood, seed);
    this.grass = new Grass(assets, points, ground, place, mood, seed);
    this.cars = new Cars(assets, COLORS, mood);
    this.ghost = new Cars(assets, ["#8fd0ff"], mood, true);
    this.spray = new Spray(mood, far.clone().multiplyScalar(0.8));
    this.glow = new Glow(mood, COLORS.length);
    this.flames = new Flames(COLORS.length);
    this.ticks.push(asphalt.tick);
    if (mood.wet === 1 || mood.snow) this.drops = falling(mood.snow ? "snow" : "rain", Math.min(1, 0.25 + mood.skyLight));
    const ridge = far.clone().multiplyScalar(0.55).lerp(new THREE.Color("#20342c").multiplyScalar(mood.skyLight), 0.35);
    this.scene.add(
      road(points, ground.height, { asphalt: asphalt.material, ground: soil }), ground.mesh, horizon(place, ground.bounds, ridge, seed),
      rocks(ground, rockMaterial(assets), place, seed), this.trees.group, this.grass.group, this.cars.group, this.spray.mesh, this.glow.group,
    );
    this.scene.add(this.flames.mesh, this.ghost.group);
    this.unseen.push(this.ghost.group, ground.mesh, this.grass.group, this.spray.mesh, this.cars.shade, this.glow.streaks);
    if (this.drops) this.unseen.push(this.drops.mesh);
    if (this.drops) this.scene.add(this.drops.mesh);
    if (place === "coast") {
      const water = waterMaterial(assets, mood);
      const sea = new THREE.Mesh(new THREE.PlaneGeometry(5000, 5000).rotateX(-Math.PI / 2).translate(0, ground.sea, 0), water.material);
      this.ticks.push(water.tick);
      this.scene.add(sea);
    }
    this.sun.shadow.camera = new THREE.OrthographicCamera(-48, 48, 48, -48, 1, 320);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.06;
    this.use(race);
    this.resize();
  }

  /** Puts the cars of another race on the same track. */
  use(race: Race) {
    this.race = race;
    this.heading = undefined;
    this.boost = 0;
    const { car } = race.setup;
    this.cars.use(carColors(car).slice(0, race.cars));
    this.ghost.group.visible = !!race.ghost;
    if (this.guided === car) return;
    // Safe speeds differ from car to car.
    this.guided = car;
    if (this.line) {
      this.unseen.splice(this.unseen.indexOf(this.line.mesh), 1);
      this.line.mesh.removeFromParent();
      this.line.mesh.geometry.dispose();
      (this.line.mesh.material as THREE.Material).dispose();
    }
    this.line = new DrivingLine(this.points, race.guide());
    this.unseen.push(this.line.mesh);
    this.scene.add(this.line.mesh);
  }

  private level = 0;
  setQuality(level: number) {
    const q = QUALITY[level];
    this.level = level;
    this.renderer.shadowMap.enabled = this.sun.castShadow = q.shadows > 0;
    if (q.shadows) this.sun.shadow.mapSize.set(q.shadows, q.shadows);
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
    this.trees.detail(q.trees);
    this.cars.detailed = this.ghost.detailed = q.cars;
    this.grass.on = q.grass;
    this.drops?.show(q.drops);
    this.spray.part = q.spray;
    this.filmOn = q.film;
    this.mirror.uniforms.mirrorOn.value = this.wet && q.mirror ? 1 : 0;
    this.resize();
  }

  resize() {
    const [w, h] = [this.canvas.clientWidth || innerWidth, this.canvas.clientHeight || innerHeight];
    this.renderer.setPixelRatio(sharpness(this.level, w, h, devicePixelRatio));
    this.renderer.setSize(w, h, false);
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    // Pictures that are not used take no memory.
    const [film, mirror] = [this.filmOn ? 1 : 0, this.mirror.uniforms.mirrorOn.value / 2];
    this.film.target.setSize(Math.max(4, size.x * film), Math.max(4, size.y * film));
    this.mirror.target.setSize(Math.max(4, Math.ceil(size.x * mirror)), Math.max(4, Math.ceil(size.y * mirror)));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  draw(between: number, time: number) {
    const { before, now } = this.race;
    const passed = Math.min(0.1, Math.max(0, (time - this.lastTime) / 1000));
    this.lastTime = time;
    this.cars.draw(before, now, between, passed, this.camera.position);
    const me = this.cars.placed[0];
    if (this.race.ghost) this.ghost.draw(this.race.ghost.before, this.race.ghost.now, between, passed, this.camera.position);

    // The camera swings after the car, so that slides and turns can be seen.
    this.heading ??= me.heading;
    const off = Math.atan2(Math.sin(me.heading - this.heading), Math.cos(me.heading - this.heading));
    this.heading += off * (1 - Math.exp(-passed * 7));
    const [c, s] = [Math.cos(this.heading), Math.sin(this.heading)];
    const fast = Math.min(1, me.speed / 60);
    this.boost += ((me.boost ? 1 : 0) - this.boost) * (1 - Math.exp(-passed * (me.boost ? 5 : 2.5)));
    const calm = this.still.matches;
    const rush = calm ? 0 : this.boost;
    const { motion } = this;
    motion.shake = calm || this.showing ? 0 : fast * fast * 0.01 + rush * 0.014;
    motion.blur = calm || this.showing || !this.filmOn ? 0 : fast * fast * 0.05 + rush * 0.09;
    // The view leans into a turn, by two degrees or so.
    motion.tilt = calm || this.showing ? 0 : Math.max(-0.045, Math.min(0.045, off * fast * 0.4));
    let fov = 50 + fast * 13 + rush * 9;
    if (this.showing) {
      this.swing += passed * 0.09;
      const a = this.heading + 0.62 + Math.sin(this.swing) * 0.3;
      const wide = this.camera.aspect > 1;
      const out = wide ? 6.4 : 8.2;
      this.camera.position.set(me.x + Math.cos(a) * out, me.y + 1.25, me.z + Math.sin(a) * out);
      this.keepInside(now[CAR.at]);
      this.look.set(me.x, me.y + (wide ? 0.6 : -1.5), me.z);
      // The car stands in the middle of what the menu leaves free, or above it on a tall screen.
      const [w, h] = [this.canvas.clientWidth, this.canvas.clientHeight];
      if (wide) this.camera.setViewOffset(w, h, -Math.min(w * 0.48, 540) / 2, 0, w, h);
      fov = wide ? 42 : 62;
    } else {
      const back = 7 - fast * 0.4 + rush * 0.5;
      this.camera.position.set(me.x - c * back, me.y + 2.15 - me.slope * back + Math.sin(time * 0.05) * motion.shake, me.z - s * back + Math.sin(time * 0.043) * motion.shake);
      this.keepInside(now[CAR.at]);
      this.look.set(me.x + c * 9, me.y + 0.95 + me.slope * 9, me.z + s * 9);
    }
    if (!this.showing && this.camera.view?.enabled) this.camera.clearViewOffset();
    this.camera.lookAt(this.look);
    this.camera.rotateZ(-motion.tilt);
    if (Math.abs(fov - this.camera.fov) > 0.1) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();
    this.dome.position.copy(this.camera.position);
    // Shadows cover the road ahead, and move in whole steps so they do not shimmer.
    const snap = (v: number) => Math.round(v / 4) * 4;
    const lead = this.showing ? 0 : 30;
    this.sun.target.position.set(snap(me.x + c * lead), snap(me.y), snap(me.z + s * lead));
    this.sun.position.copy(this.sun.target.position).add(this.sunAt);
    const [hc, hs] = [Math.cos(me.heading), Math.sin(me.heading)];
    this.beam.position.set(me.x + hc * 1.9, me.y + 0.85, me.z + hs * 1.9);
    this.beam.target.position.set(me.x + hc * 26, me.y + 0.1 + me.slope * 26, me.z + hs * 26);

    this.line.mesh.visible = this.lineOn && !this.showing;
    this.line.draw(now[CAR.at], me.speed);

    this.trees.look(this.camera.position, this.ahead.subVectors(this.look, this.camera.position).setY(0).normalize());
    this.grass.look(this.camera.position);
    for (const tick of this.ticks) tick(time / 1000);
    this.spray.draw(this.cars.placed, passed, this.renderer.domElement.height);
    this.glow.draw(this.cars.placed, this.camera);
    // Without the film's glow, very bright flames would only turn white.
    this.flames.draw(this.cars.placed, passed, this.filmOn ? 4 : 1.3);
    this.drops?.draw(time / 1000, this.camera.position, this.ahead.set(c * me.speed, 0, s * me.speed));
    this.renderer.info.reset();
    if (this.mirror.uniforms.mirrorOn.value) {
      this.mirror.uniforms.mirrorOn.value = 0;
      this.mirror.draw(this.renderer, this.scene, this.camera, me, this.unseen);
      this.mirror.uniforms.mirrorOn.value = 1;
    }
    this.renderer.setRenderTarget(this.filmOn ? this.film.target : null);
    this.renderer.render(this.scene, this.camera);
    if (this.filmOn) this.film.draw(this.renderer, motion.blur, time);
  }

  /** Keeps the camera on the driver's side of the rail. */
  private keepInside(at: number) {
    const eye = this.camera.position;
    const n = this.points.length;
    const here = Math.floor(at / 2);
    let near = this.points[0];
    let least = Infinity;
    for (let i = here - 5; i <= here + 5; i++) {
      const p = this.points[((i % n) + n) % n];
      const far = (p.x - eye.x) ** 2 + (p.z - eye.z) ** 2;
      if (far < least) [near, least] = [p, far];
    }
    const [c, s] = [Math.cos(near.heading), Math.sin(near.heading)];
    const side = (eye.z - near.z) * c - (eye.x - near.x) * s;
    const past = Math.abs(side) - (near.width / 2 + WALL - 0.4);
    if (past <= 0) return;
    eye.x += s * Math.sign(side) * past;
    eye.z -= c * Math.sign(side) * past;
  }

  /** Prepares every picture and shader now, so that the first corner does not stutter. */
  async ready() {
    const { pictures, ground, view, noise } = this.assets;
    // One at a time, so that the page answers in between.
    for (const t of [...Object.values(pictures), ...Object.values(ground).flatMap((g) => [g.color, g.normal]), view, noise]) {
      this.renderer.initTexture(t);
      await new Promise((next) => setTimeout(next));
    }
    this.ghost.group.visible = true;
    // Shaders differ with and without the film, and quality may drop mid-race.
    for (const target of [this.film.target, null]) {
      this.renderer.setRenderTarget(target);
      const done = this.renderer.compileAsync(this.scene, this.camera);
      this.renderer.setRenderTarget(null);
      await done;
    }
    this.ghost.group.visible = !!this.race.ghost;
  }

  end() {
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      for (const m of [mesh.material ?? []].flat()) m.dispose();
    });
    this.film.target.dispose();
    this.mirror.target.dispose();
    this.renderer.dispose();
    // Browsers allow only a few 3D views at once, so this one is given back now.
    if (!this.renderer.getContext().isContextLost()) this.renderer.forceContextLoss();
  }
}

function rockMaterial(a: Assets) {
  const m = new THREE.MeshStandardMaterial({ map: a.ground.rock.color, normalMap: a.ground.rock.normal, roughness: 0.9, color: "#a9a9a4" });
  return m;
}
