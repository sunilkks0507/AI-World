import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Mover, Sim } from '../sim/sim.ts';
import { City } from './city.ts';
import { Actors } from './actors.ts';
import { hopeOf, mixTones, smooth, toColors } from './look.ts';

export type Picked = { type: 'person' | 'robot'; id: number };

/** Camera, light, sky and the frame loop's drawing half. It only reads the simulation. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(42, 1, 1, 700);
  readonly controls: OrbitControls;
  readonly city = new City();
  readonly actors: Actors;
  follow: Picked | null = null;
  private readonly canvas: HTMLCanvasElement;
  private readonly scene = new THREE.Scene();
  private readonly sun = new THREE.DirectionalLight('#fff', 3);
  private readonly sky = new THREE.HemisphereLight('#fff', '#888', 1.2);
  private readonly dome: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly tones = {
    top: toColors(['#5d6064', '#6fa9d6', '#4fb0f0']),
    low: toColors(['#a08e78', '#d6e4ea', '#ffe9c9']),
    sun: toColors(['#d8c4a4', '#fff1dc', '#ffe2ae']),
  };
  private readonly dusk = new THREE.Color('#ff9d5c');
  private readonly v = new THREE.Vector3();
  private readonly tents = new Set<number>();
  private hope = 0.5;
  private time = 0;
  private evening = 0;

  constructor(canvas: HTMLCanvasElement, population: number) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.actors = new Actors(population);
    this.scene.fog = new THREE.Fog('#fff', 90, 260);

    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(500, 24, 12),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: { top: { value: new THREE.Color() }, low: { value: new THREE.Color() } },
        vertexShader: 'varying float h; void main(){ h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: 'uniform vec3 top; uniform vec3 low; varying float h; void main(){ gl_FragColor = vec4(mix(low, top, smoothstep(0.0, 0.42, h)), 1.0);\n#include <colorspace_fragment>\n}',
      }),
    );

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const s = this.sun.shadow.camera;
    s.left = -75; s.right = 75; s.top = 62; s.bottom = -62; s.near = 10; s.far = 230;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.06;
    this.scene.add(this.dome, this.sun, this.sun.target, this.sky, this.city.group, this.actors.group);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = 1.45;
    this.controls.minDistance = 9;
    this.controls.maxDistance = 125;
    this.controls.addEventListener('start', () => { this.touched = true; });
    this.home();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  /** True once the viewer has moved the camera; until then it drifts slowly. */
  touched = false;

  home() {
    this.follow = null;
    this.touched = false;
    this.controls.target.set(9, 1, 4);
    const far = this.canvas.clientWidth < this.canvas.clientHeight ? 1.45 : 1;
    this.camera.position.set(17 * far, 41 * far, 76 * far);
  }

  private resize() {
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private mover(sim: Sim, p: Picked): Mover | undefined {
    return p.type === 'person' ? sim.people.find((q) => q.id === p.id && !q.gone) : sim.robots.find((q) => q.id === p.id);
  }

  /** Screen position of someone, for name tags. Null when off screen. */
  project(sim: Sim, p: Picked, blend: number, height = 3): { x: number; y: number } | null {
    const m = this.mover(sim, p);
    if (!m) return null;
    this.actors.position(m, blend, this.v).setY(height).project(this.camera);
    if (this.v.z > 1 || Math.abs(this.v.x) > 1.05 || Math.abs(this.v.y) > 1.05) return null;
    return { x: ((this.v.x + 1) / 2) * this.canvas.clientWidth, y: ((1 - this.v.y) / 2) * this.canvas.clientHeight };
  }

  /** Find the resident or robot nearest to a click. */
  pick(sim: Sim, x: number, y: number, blend: number): Picked | null {
    let best: Picked | null = null;
    let near = 30;
    const test = (p: Picked) => {
      const s = this.project(sim, p, blend, 1.3);
      if (!s) return;
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < near) { near = d; best = p; }
    };
    for (const p of sim.people) if (!p.gone && (p.moving || p.place.id === 'square' || p.place.id === 'tent')) test({ type: 'person', id: p.id });
    for (const r of sim.robots) test({ type: 'robot', id: r.id });
    return best;
  }

  /** `cityDt` is how much time passes for the city: 0 when paused, more when fast. */
  render(sim: Sim, dt: number, cityDt: number, blend: number, calm: boolean) {
    this.time += cityDt;
    const ease = 1 - Math.exp(-dt * 0.9);
    this.hope += (hopeOf(sim.scores) - this.hope) * ease;
    const phase = sim.dayPhase;
    const dusk = smooth(0.6, 0.86, phase) * (1 - smooth(0.94, 1, phase));
    this.evening += (dusk - this.evening) * (1 - Math.exp(-dt * 2));

    const { top, low } = this.dome.material.uniforms as { top: { value: THREE.Color }; low: { value: THREE.Color } };
    mixTones(top.value, this.tones.top, this.hope).multiplyScalar(1 - this.evening * 0.3);
    mixTones(low.value, this.tones.low, this.hope).lerp(this.dusk, this.evening * 0.45);
    const fog = this.scene.fog as THREE.Fog;
    fog.color.copy(low.value);
    fog.near = 40 + this.hope * 90;
    fog.far = 150 + this.hope * 190;
    mixTones(this.sun.color, this.tones.sun, this.hope).lerp(this.dusk, this.evening * 0.55);
    this.sun.intensity = (1.5 + this.hope * 2) * (1 - this.evening * 0.35);
    this.sun.position.set(-34 - this.evening * 26, 72 - this.evening * 26, 46);
    this.sky.color.copy(top.value).lerp(low.value, 0.5);
    this.sky.groundColor.set('#8d8a72');
    this.sky.intensity = 2.3 - this.hope * 0.2;

    this.tents.clear();
    for (const p of sim.people) if (p.tent !== null && !p.gone) this.tents.add(p.tent);
    this.city.update(this.time, dt, cityDt, this.hope, sim.ownership, this.tents, this.evening, sim);
    this.actors.update(sim, this.time, dt, blend);

    if (this.follow) {
      const m = this.mover(sim, this.follow);
      if (m) {
        this.actors.position(m, blend, this.v).setY(2);
        const step = this.v.sub(this.controls.target).multiplyScalar(1 - Math.exp(-dt * 3.5));
        this.controls.target.add(step);
        this.camera.position.add(step);
        const away = this.camera.position.distanceTo(this.controls.target);
        if (away > 34) this.camera.position.lerp(this.controls.target, 1 - Math.exp(-dt * 0.9));
      } else this.follow = null;
    }
    this.controls.autoRotate = !this.touched && !this.follow && !calm;
    this.controls.autoRotateSpeed = 0.22;
    this.controls.target.x = Math.max(-60, Math.min(60, this.controls.target.x));
    this.controls.target.z = Math.max(-45, Math.min(48, this.controls.target.z));
    this.controls.target.y = Math.max(0, Math.min(14, this.controls.target.y));
    this.controls.update();
    this.dome.position.copy(this.camera.position);
    this.renderer.render(this.scene, this.camera);
  }
}
