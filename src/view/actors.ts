import * as THREE from 'three';
import { paint } from './paint.ts';
import type { BodyId } from '../sim/cast.ts';
import type { Mover, Person, Robot, Sim } from '../sim/sim.ts';

const SKIN = ['#f2c9a4', '#d9a06f', '#a86c43', '#7b4a2d', '#eab98f', '#5e3a26'];
const HAIR = ['#1f1a17', '#3b2a1f', '#7a4d2a', '#c9a15a', '#8b8b8b', '#241d2b'];
const SHIRT = ['#e4572e', '#2e86ab', '#f2b134', '#6a994e', '#bc4b51', '#5b5f97', '#f28482', '#3d9a8b', '#f4f1de', '#8e6c88'];
const TROUSERS = ['#2f3e52', '#4a4238', '#51606b', '#39424e', '#6b5b4b'];

/** One shape drawn many times. Only the copies added this frame are drawn. */
class Part {
  readonly mesh: THREE.InstancedMesh;
  private n = 0;
  constructor(group: THREE.Group, geo: THREE.BufferGeometry, max: number) {
    this.mesh = new THREE.InstancedMesh(geo, paint(), max);
    this.mesh.setColorAt(0, new THREE.Color());
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(this.mesh);
  }
  add(matrix: THREE.Matrix4, color: THREE.Color) {
    this.mesh.setMatrixAt(this.n, matrix);
    this.mesh.setColorAt(this.n++, color);
  }
  /** Send this frame's copies to be drawn, and start again. */
  flush() {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    this.n = 0;
    this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor!.needsUpdate = true;
  }
}

type PersonKit = Record<'torso' | 'head' | 'hair' | 'legs' | 'arms' | 'sign', Part>;
type RobotKit = Record<'body' | 'head' | 'eye' | 'arms' | 'base' | 'crate', Part>;
interface Outfit { skin: THREE.Color; hair: THREE.Color; shirt: THREE.Color; trousers: THREE.Color }

const MAX_BOTS = 130;
/** Beyond this distance from the camera, people and robots use simpler shapes. */
const NEAR = 42;
const CLOTHES: Record<BodyId, string> = { asha: '#ff6b35', victor: '#1b1f3b', rao: '#8e3fa3', lin: '#f7fbfb', kabir: '#d99a1e' };
const PAPER = new THREE.Color('#fff6e0');
const CRATE = new THREE.Color('#c08a4e');
const SHADE = new THREE.Color('#0d1420');
/** Anyone standing still in another place has gone inside. */
const OUTDOORS = new Set(['square', 'tent', 'park', 'post', 'walking']);
export const isOutside = (m: Mover) => m.moving || OUTDOORS.has(m.place.id);

/** Draws every resident and robot as a few shared shapes, so a crowd costs only a handful of draw calls. */
export class Actors {
  readonly group = new THREE.Group();
  private readonly people: { near: PersonKit; far: PersonKit };
  private readonly bots: { near: RobotKit; far: RobotKit };
  private outfits: Outfit[] = [];
  private readonly root = new THREE.Matrix4();
  private readonly local = new THREE.Matrix4();
  private readonly rot = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly pos = new THREE.Vector3();
  private readonly size = new THREE.Vector3(1, 1, 1);
  private readonly angles = new Map<string, number>();
  /** A soft dark disc under everyone, in place of costly real-time shadows. */
  private readonly shade: Part;

  constructor(count: number) {
    const g = this.group;
    this.shade = new Part(g, new THREE.CircleGeometry(0.62, 8).rotateX(-Math.PI / 2), count + MAX_BOTS);
    this.shade.mesh.material = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.28, depthWrite: false });
    const limb = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d).translate(0, -h / 2, 0);
    const person = (near: boolean): PersonKit => ({
      torso: new Part(g, near ? new THREE.CapsuleGeometry(0.29, 0.42, 2, 8) : new THREE.CylinderGeometry(0.2, 0.3, 0.9, 5), count),
      head: new Part(g, near ? new THREE.SphereGeometry(0.25, 8, 6) : new THREE.IcosahedronGeometry(0.27, 0), count),
      hair: new Part(g, near ? new THREE.SphereGeometry(0.275, 8, 4, 0, Math.PI * 2, 0, Math.PI * 0.52) : new THREE.SphereGeometry(0.3, 6, 2, 0, Math.PI * 2, 0, Math.PI * 0.5), count),
      legs: new Part(g, limb(0.2, 0.75, 0.24), count * 2),
      arms: new Part(g, limb(0.14, 0.62, 0.16), count * 2),
      sign: new Part(g, new THREE.BoxGeometry(0.95, 0.6, 0.06), count),
    });
    const robot = (near: boolean): RobotKit => ({
      body: new Part(g, near ? new THREE.CapsuleGeometry(0.42, 0.5, 2, 9) : new THREE.CylinderGeometry(0.34, 0.44, 1.2, 6), MAX_BOTS),
      head: new Part(g, new THREE.BoxGeometry(0.62, 0.46, 0.5), MAX_BOTS),
      eye: new Part(g, new THREE.BoxGeometry(0.48, 0.14, 0.06), MAX_BOTS),
      arms: new Part(g, limb(0.16, 0.75, 0.18), MAX_BOTS * 2),
      base: new Part(g, new THREE.CylinderGeometry(0.4, 0.5, 0.36, near ? 12 : 5), MAX_BOTS),
      crate: new Part(g, new THREE.BoxGeometry(0.8, 0.6, 0.6), MAX_BOTS),
    });
    this.people = { near: person(true), far: person(false) };
    this.bots = { near: robot(true), far: robot(false) };
  }

  /** Clothes and hair are fixed for a run. */
  dress(people: readonly Person[]) {
    const of = (list: readonly string[], i: number) => new THREE.Color(list[i % list.length]!);
    this.outfits = people.map(({ id, character }) => ({
      skin: of(SKIN, id * 5),
      hair: of(HAIR, id * 5 + (id >> 2)),
      shirt: character ? new THREE.Color(CLOTHES[character]) : of(SHIRT, id * 7),
      trousers: of(TROUSERS, id),
    }));
    this.angles.clear();
  }

  static at(m: Mover, blend: number, out: THREE.Vector3) {
    return out.set(m.px + (m.x - m.px) * blend, 0, m.pz + (m.z - m.pz) * blend);
  }

  /** Small sideways offset so people don't walk in one straight line. */
  static drift(id: number) {
    return (((id * 37) % 17) / 16 - 0.5) * 2.6;
  }

  position(m: Mover, blend: number, out: THREE.Vector3) {
    Actors.at(m, blend, out);
    const o = Actors.drift(m.id);
    return out.set(out.x + o * 0.7, 0, out.z + o * 0.6);
  }

  private setRoot(key: string, m: Mover, blend: number, dt: number, scale: number, lift: number) {
    let a = this.angles.get(key) ?? m.heading;
    let d = (m.heading - a) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    a += d * Math.min(1, dt * 9);
    this.angles.set(key, a);
    this.position(m, blend, this.pos).setY(lift);
    this.root.compose(this.pos, this.q.setFromAxisAngle(this.up, a), this.size.setScalar(scale));
  }

  private put(part: Part, color: THREE.Color, x: number, y: number, z: number, rx = 0, rz = 0) {
    this.local.makeTranslation(x, y, z);
    if (rx) this.local.multiply(this.rot.makeRotationX(rx));
    if (rz) this.local.multiply(this.rot.makeRotationZ(rz));
    part.add(this.local.premultiply(this.root), color);
  }

  update(sim: Sim, t: number, dt: number, blend: number, eye: THREE.Vector3) {
    for (const p of sim.people) if (!p.gone && isOutside(p)) this.drawPerson(p, t, dt, blend, eye);
    for (const r of sim.robots.slice(0, MAX_BOTS)) if (isOutside(r)) this.drawRobot(r, t, dt, blend, eye);
    this.shade.flush();
    for (const kit of [this.people.near, this.people.far, this.bots.near, this.bots.far]) for (const part of Object.values(kit)) part.flush();
  }

  private drawPerson(p: Person, t: number, dt: number, blend: number, eye: THREE.Vector3) {
    const phase = t * 9 + p.id;
    const swing = p.moving ? Math.sin(phase) * 0.65 : 0;
    const cheer = p.activity === 'protest' && !p.moving;
    const bounce = p.moving ? Math.abs(Math.cos(phase)) * 0.05 : cheer ? Math.max(0, Math.sin(t * 6 + p.id)) * 0.14 : 0;
    const small = p.job === 'none' && !p.displaced && p.id % 3 === 0;
    this.setRoot(`p${p.id}`, p, blend, dt, small ? 0.92 : p.character ? 1.36 : 1.22, bounce);
    const k = this.pos.distanceTo(eye) < NEAR ? this.people.near : this.people.far;
    const { skin, hair, shirt, trousers } = this.outfits[p.id]!;
    this.shade.add(this.local.makeTranslation(this.pos.x, 0.13, this.pos.z), SHADE);
    const sad = p.mood < 38 ? 0.2 : 0;
    this.put(k.torso, shirt, 0, 1.12, 0, sad);
    this.put(k.head, skin, 0, 1.76, sad * 0.6);
    this.put(k.hair, hair, 0, 1.79, sad * 0.6 - 0.02);
    this.put(k.legs, trousers, -0.13, 0.77, 0, swing);
    this.put(k.legs, trousers, 0.13, 0.77, 0, -swing);
    this.put(k.arms, shirt, -0.36, 1.42, 0, cheer ? -2.7 + Math.sin(t * 6 + p.id) * 0.25 : -swing * 0.9, -0.1);
    this.put(k.arms, shirt, 0.36, 1.42, 0, cheer ? -2.9 : swing * 0.9, 0.1);
    if (cheer && p.id % 2 === 0) this.put(k.sign, PAPER, 0.3, 2.5, 0.2, 0, Math.sin(t * 3 + p.id) * 0.12);
  }

  private readonly paint = {
    helper: { shell: new THREE.Color('#f7f9f8'), trim: new THREE.Color('#38b6a5'), eye: new THREE.Color('#1fd3c1'), scale: 1 },
    worker: { shell: new THREE.Color('#f0a02c'), trim: new THREE.Color('#4a4f57'), eye: new THREE.Color('#fff2b0'), scale: 1.12 },
    enforcer: { shell: new THREE.Color('#2a2e35'), trim: new THREE.Color('#15171b'), eye: new THREE.Color('#ff3b2f'), scale: 1.42 },
  };

  private drawRobot(r: Robot, t: number, dt: number, blend: number, eye: THREE.Vector3) {
    const look = this.paint[r.kind];
    this.setRoot(`r${r.id}`, r, blend, dt, look.scale, 0);
    const k = this.pos.distanceTo(eye) < NEAR ? this.bots.near : this.bots.far;
    this.shade.add(this.local.makeScale(1.35, 1, 1.35).setPosition(this.pos.x, 0.135, this.pos.z), SHADE);
    const carry = r.carrying && r.kind === 'worker';
    const sway = r.moving ? Math.sin(t * 7 + r.id) * 0.3 : 0;
    this.put(k.base, look.trim, 0, 0.2, 0);
    this.put(k.body, look.shell, 0, 0.98, 0);
    this.put(k.head, look.shell, 0, 1.82, 0);
    this.put(k.eye, look.eye, 0, 1.85, 0.26);
    this.put(k.arms, look.trim, -0.52, 1.36, 0, carry ? -1.4 : sway);
    this.put(k.arms, look.trim, 0.52, 1.36, 0, carry ? -1.4 : -sway);
    if (carry) this.put(k.crate, CRATE, 0, 1.3, 0.78);
  }

  /** Street guides wear blue and white. Robots that may act alone are black, with a red eye. */
  setPatrol(friendly: boolean) {
    const e = this.paint.enforcer;
    e.shell.set(friendly ? '#eef4f8' : '#2a2e35');
    e.trim.set(friendly ? '#1f7fc4' : '#15171b');
    e.eye.set(friendly ? '#5cc8ff' : '#ff3b2f');
    e.scale = friendly ? 1.15 : 1.42;
  }
}
