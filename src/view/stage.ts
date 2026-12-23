import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Mover, Sim } from '../sim/sim.ts';
import { City } from './city.ts';
import { Actors, isOutside } from './actors.ts';
import type { DecisionId } from '../sim/decisions.ts';
import { DATA_X } from '../sim/layout.ts';
import { shared } from './paint.ts';
import { hopeOf, mixTones, smooth, toColors } from './look.ts';

export type Picked = { type: 'person' | 'robot' | 'civic'; id: number };

export type Spot = readonly [x: number, z: number, distance: number];
/** Where to look after each decision, so the change is easy to see. */
export const FOCUS: Record<DecisionId, Spot> = {
  ownership: [48, -16, 62], jobs: [30, 20, 52], enforcement: [0, 4, 48], control: [98, -18, 58], asi: [100, -20, 66],
  restart: [22, 22, 46], mistake: [-74, -12, 48], privacy: [-4, 2, 46], lastword: [44, 32, 50],
};

/** Share of full resolution at each step down. */
const RATIOS = [1, 0.8, 0.65, 0.5];

/** True when the browser has no graphics chip to use and draws with the main processor instead. */
function drawsInSoftware(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return false;
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /swiftshader|llvmpipe|softpipe|basic render|software|warp/i.test(name);
}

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
    const software = drawsInSoftware();
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !software });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.level = software ? 1 : 0;
    this.actors = new Actors(population);

    // The sky's blend is worked out per corner too, so it costs almost nothing to fill.
    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(500, 16, 28),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: { top: { value: new THREE.Color() }, low: { value: new THREE.Color() } },
        vertexShader: `uniform vec3 top, low; varying vec3 c;
          void main() {
            vec3 k = mix(low, top, smoothstep(0.0, 0.42, normalize(position).y)) * 0.82;
            k = clamp((k * (2.51 * k + 0.03)) / (k * (2.43 * k + 0.59) + 0.14), 0.0, 1.0);
            c = pow(k, vec3(1.0 / 2.2));
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: 'varying vec3 c; void main() { gl_FragColor = vec4(c, 1.0); }',
      }),
    );
    this.dome.renderOrder = 1; // after the city, so hidden sky is never filled
    this.scene.add(this.dome, this.city.group, this.actors.group);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = 1.45;
    this.controls.minDistance = 9;
    this.controls.maxDistance = 190;
    this.controls.addEventListener('start', () => { this.touched = true; this.goal = null; });
    this.home();
    this.jump();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  level: number;
  private readonly watch = { last: 0, time: 0, frames: 0, slow: 0, skip: 30 };

  /** True once the viewer has moved the camera; until then it drifts slowly. */
  touched = false;

  /** Where the camera is gliding to, if anywhere. */
  private goal: { target: THREE.Vector3; eye: THREE.Vector3 } | null = null;

  /** Tall phone screens need to stand further back. */
  private get back() { return this.canvas.clientWidth < this.canvas.clientHeight ? 1.45 : 1; }

  private glide(target: THREE.Vector3, eye: THREE.Vector3) {
    this.follow = null;
    this.goal = { target, eye };
  }

  /** Glide back to the middle of the city. */
  home() {
    const f = this.back;
    this.touched = false;
    this.glide(new THREE.Vector3(9, 1, 4), new THREE.Vector3(17 * f, 41 * f, 76 * f));
  }

  wholeCity() {
    const f = this.back;
    this.touched = true;
    this.glide(new THREE.Vector3(8, 0, 0), new THREE.Vector3(12, 88 * f, 128 * f));
  }

  lookAt([x, z, distance]: Spot) {
    const d = distance * this.back;
    this.glide(new THREE.Vector3(x, 3, z), new THREE.Vector3(x - d * 0.18, d * 0.52, z + d * 0.84));
  }

  /** Skip the glide and go straight there. */
  jump() {
    if (!this.goal) return;
    this.controls.target.copy(this.goal.target);
    this.camera.position.copy(this.goal.eye);
    this.goal = null;
  }

  /** Drop the drawing resolution one step if this computer can't keep up. It never flickers back up. */
  private watchSpeed(now: number) {
    const w = this.watch;
    const gap = now - w.last;
    w.last = now;
    // Ignore start-up, and pauses from a hidden tab.
    if (gap > 3000 || w.skip > 0) { w.skip = gap > 3000 ? 20 : w.skip - 1; w.time = w.frames = 0; return; }
    w.time += gap;
    w.frames++;
    if (w.time < 1500) return;
    const slow = w.frames / (w.time / 1000) < 27;
    w.slow = slow ? w.slow + 1 : 0;
    w.time = w.frames = 0;
    if (w.slow >= 2 && this.level < RATIOS.length - 1) {
      w.slow = 0;
      this.level++;
      this.resize();
    }
  }

  private resize() {
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5) * RATIOS[this.level]!);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private mover(sim: Sim, p: Picked): Mover | undefined {
    return p.type === 'person' ? sim.people.find((q) => q.id === p.id && !q.gone) : sim.robots.find((q) => q.id === p.id);
  }

  /** Screen position of someone, for name tags. Null when off screen. */
  project(sim: Sim, p: Picked, blend: number, height = 3): { x: number; y: number } | null {
    if (p.type === 'civic') this.v.set(DATA_X, 18, -22);
    else {
      const m = this.mover(sim, p);
      if (!m) return null;
      this.actors.position(m, blend, this.v).setY(height);
    }
    this.v.project(this.camera);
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
    for (const p of sim.people) if (!p.gone && isOutside(p)) test({ type: 'person', id: p.id });
    for (const r of sim.robots) if (isOutside(r)) test({ type: 'robot', id: r.id });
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
    shared.fogColor.value.copy(low.value);
    // From high up the haze starts further away, so the whole city stays visible.
    const away = Math.max(0, this.camera.position.distanceTo(this.controls.target) - 85) * 1.15;
    shared.fogRange.value.set(62 + this.hope * 68 + away, 200 + this.hope * 140 + away);
    mixTones(shared.sunColor.value, this.tones.sun, this.hope).lerp(this.dusk, this.evening * 0.5);
    shared.sunColor.value.multiplyScalar((0.62 + this.hope * 0.62) * (1 - this.evening * 0.4));
    shared.skyColor.value.copy(top.value).lerp(low.value, 0.55).multiplyScalar(0.92 - this.hope * 0.12);
    shared.earthColor.value.set('#8d8a72').multiplyScalar(0.55);

    this.tents.clear();
    for (const p of sim.people) if (p.tent !== null && !p.gone) this.tents.add(p.tent);
    this.city.update(this.time, dt, cityDt, this.hope, sim, this.tents, this.evening);
    this.actors.setPatrol(sim.pick('enforcement') !== 2);
    this.actors.update(sim, this.time, dt, blend, this.camera.position);

    if (calm) this.jump();
    if (this.goal) {
      const k = 1 - Math.exp(-dt * 1.7);
      this.controls.target.lerp(this.goal.target, k);
      this.camera.position.lerp(this.goal.eye, k);
      if (this.camera.position.distanceTo(this.goal.eye) < 0.4) this.goal = null;
    }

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
    this.controls.autoRotate = !this.touched && !this.follow && !this.goal && !calm;
    this.controls.autoRotateSpeed = 0.22;
    this.controls.target.x = Math.max(-100, Math.min(112, this.controls.target.x));
    this.controls.target.z = Math.max(-45, Math.min(48, this.controls.target.z));
    this.controls.target.y = Math.max(0, Math.min(14, this.controls.target.y));
    this.controls.update();
    this.dome.position.copy(this.camera.position);
    this.city.updateShade(this.renderer, performance.now() / 1000, this.hope);
    this.renderer.render(this.scene, this.camera);
    this.watchSpeed(performance.now());
  }
}
