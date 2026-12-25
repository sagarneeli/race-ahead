import * as THREE from "three";
import type { Race } from "../engine/game";
import { trackPoints } from "../engine/game";
import { Cars } from "./cars";
import { QUALITY } from "./quality";
import { readPoints, road } from "./road";
import { land, plants } from "./scenery";
import { falling } from "./weather";

export const CAR_COLORS = ["#e8452f", "#f2b632", "#2f6f8f", "#f3efe2", "#3f7d5a", "#7a4b8c"];

export class Scene {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(62, 1, 0.3, 1400);
  private cars: Cars;
  private rain = falling("rain");
  private trees: ReturnType<typeof plants>;
  private sun = new THREE.DirectionalLight("#fff1d6", 2.6);
  private look = new THREE.Vector3();
  private heading: number | undefined;
  private lastTime = 0;

  constructor(private canvas: HTMLCanvasElement, private race: Race) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    const sky = "#b9d3d6";
    this.scene.background = new THREE.Color(sky);
    this.scene.fog = new THREE.Fog(sky, 90, 620);
    this.scene.add(new THREE.HemisphereLight("#dfeef2", "#5d6b4a", 1.7), this.sun, this.sun.target);

    const points = readPoints(trackPoints(race.setup.code));
    const ground = land(points, { low: "#7d9a5b", high: "#c9b27c" }, race.setup.seed);
    this.trees = plants(ground, ["#2f5d46", "#3d7050", "#4f8159"], race.setup.seed);
    this.cars = new Cars(CAR_COLORS.slice(0, race.cars));
    this.scene.add(
      road(points, { asphalt: "#4a525a", line: "#f3efe2", curbA: "#e8452f", curbB: "#f3efe2", verge: "#8fa566", barrier: "#d9d2bd", earth: "#7d7455" }),
      ground.mesh, this.trees.mesh, this.cars.group, this.rain.mesh,
    );
    this.sun.shadow.camera = new THREE.OrthographicCamera(-55, 55, 55, -55, 1, 260);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.05;
    this.resize();
  }

  setQuality(level: number) {
    const q = QUALITY[level];
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, q.pixels));
    this.renderer.shadowMap.enabled = this.sun.castShadow = q.shadows > 0;
    if (q.shadows) this.sun.shadow.mapSize.set(q.shadows, q.shadows);
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
    this.trees.show(q.plants);
    this.rain.show(q.drops);
    this.resize();
  }

  resize() {
    const [w, h] = [this.canvas.clientWidth || innerWidth, this.canvas.clientHeight || innerHeight];
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  draw(between: number, time: number) {
    const { before, now } = this.race;
    this.cars.draw(before, now, between);
    const me = Cars.at(before, now, 0, between);
    const passed = Math.min(0.1, (time - this.lastTime) / 1000);
    this.lastTime = time;

    // The camera swings after the car, so that slides and turns can be seen.
    this.heading ??= me.heading;
    const off = Math.atan2(Math.sin(me.heading - this.heading), Math.cos(me.heading - this.heading));
    this.heading += off * (1 - Math.exp(-passed * 7));
    const [c, s] = [Math.cos(this.heading), Math.sin(this.heading)];
    const back = 6.6 + me.speed * 0.02;
    this.camera.position.set(me.x - c * back, me.y + 2.7 - me.slope * back, me.z - s * back);
    this.look.set(me.x + c * 9, me.y + 1.0 + me.slope * 9, me.z + s * 9);
    this.camera.lookAt(this.look);
    const fov = 60 + me.speed * 0.3;
    if (Math.abs(fov - this.camera.fov) > 0.1) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    // Shadows cover the road ahead, and move in whole steps so they do not shimmer.
    const snap = (v: number) => Math.round(v / 4) * 4;
    this.sun.target.position.set(snap(me.x + c * 30), snap(me.y), snap(me.z + s * 30));
    this.sun.position.copy(this.sun.target.position).add(new THREE.Vector3(70, 95, -45));
    this.rain.draw(time / 1000, this.camera.position, new THREE.Vector3(c * me.speed, 0, s * me.speed));
    this.renderer.render(this.scene, this.camera);
  }

  end() {
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      for (const m of [mesh.material ?? []].flat()) m.dispose();
    });
    this.renderer.dispose();
  }
}
