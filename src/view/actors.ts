import * as THREE from 'three';
import { paint } from './paint.ts';
import type { Mover, Person, Robot, Sim } from '../sim/sim.ts';

const SKIN = ['#f2c9a4', '#d9a06f', '#a86c43', '#7b4a2d', '#eab98f', '#5e3a26'];
const HAIR = ['#1f1a17', '#3b2a1f', '#7a4d2a', '#c9a15a', '#8b8b8b', '#241d2b'];
const SHIRT = ['#e4572e', '#2e86ab', '#f2b134', '#6a994e', '#bc4b51', '#5b5f97', '#f28482', '#3d9a8b', '#f4f1de', '#8e6c88'];
const TROUSERS = ['#2f3e52', '#4a4238', '#51606b', '#39424e', '#6b5b4b'];

class Part {
  readonly mesh: THREE.InstancedMesh;
  constructor(group: THREE.Group, geo: THREE.BufferGeometry, count: number, color?: string) {
    this.mesh = new THREE.InstancedMesh(geo, paint(), count);
    if (color) for (let i = 0; i < count; i++) this.mesh.setColorAt(i, new THREE.Color(color));
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(this.mesh);
  }
}

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

/** Draws every resident and robot as a few shared shapes, so a crowd costs only a handful of draw calls. */
export class Actors {
  readonly group = new THREE.Group();
  private readonly people: Record<'torso' | 'head' | 'hair' | 'legL' | 'legR' | 'armL' | 'armR' | 'sign', Part>;
  private readonly bots: Record<'body' | 'head' | 'eye' | 'armL' | 'armR' | 'base' | 'crate', Part>;
  private readonly root = new THREE.Matrix4();
  private readonly local = new THREE.Matrix4();
  private readonly rot = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly pos = new THREE.Vector3();
  private readonly size = new THREE.Vector3(1, 1, 1);
  private readonly angles = new Map<string, number>();
  private readonly maxBots = 40;
  /** A soft dark disc under everyone, in place of costly real-time shadows. */
  private readonly shade: THREE.InstancedMesh;
  private readonly count: number;

  constructor(count: number) {
    const g = this.group;
    this.count = count;
    const disc = new THREE.CircleGeometry(0.62, 10).rotateX(-Math.PI / 2);
    this.shade = new THREE.InstancedMesh(disc, new THREE.MeshBasicMaterial({ color: '#0d1420', transparent: true, opacity: 0.28, depthWrite: false }), count + this.maxBots);
    this.shade.frustumCulled = false;
    g.add(this.shade);
    const limb = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d).translate(0, -h / 2, 0);
    this.people = {
      torso: new Part(g, new THREE.CapsuleGeometry(0.29, 0.42, 2, 8), count),
      head: new Part(g, new THREE.SphereGeometry(0.25, 8, 6), count),
      hair: new Part(g, new THREE.SphereGeometry(0.275, 8, 4, 0, Math.PI * 2, 0, Math.PI * 0.52), count),
      legL: new Part(g, limb(0.2, 0.75, 0.24), count),
      legR: new Part(g, limb(0.2, 0.75, 0.24), count),
      armL: new Part(g, limb(0.14, 0.62, 0.16), count),
      armR: new Part(g, limb(0.14, 0.62, 0.16), count),
      sign: new Part(g, new THREE.BoxGeometry(0.95, 0.6, 0.06), count, '#fff6e0'),
    };
    this.bots = {
      body: new Part(g, new THREE.CapsuleGeometry(0.42, 0.5, 2, 9), this.maxBots),
      head: new Part(g, new THREE.BoxGeometry(0.62, 0.46, 0.5), this.maxBots),
      eye: new Part(g, new THREE.BoxGeometry(0.48, 0.14, 0.06), this.maxBots),
      armL: new Part(g, limb(0.16, 0.75, 0.18), this.maxBots),
      armR: new Part(g, limb(0.16, 0.75, 0.18), this.maxBots),
      base: new Part(g, new THREE.CylinderGeometry(0.4, 0.5, 0.36, 12), this.maxBots),
      crate: new Part(g, new THREE.BoxGeometry(0.8, 0.6, 0.6), this.maxBots, '#c08a4e'),
    };
  }

  /** Clothes and hair are fixed for a run. */
  dress(people: readonly Person[]) {
    const c = new THREE.Color();
    const p = this.people;
    for (const { id, character } of people) {
      const skin = c.set(SKIN[(id * 5) % SKIN.length]!).clone();
      const shirt = new THREE.Color(character === 'asha' ? '#ff6b35' : character === 'victor' ? '#1b1f3b' : SHIRT[(id * 7) % SHIRT.length]!);
      p.torso.mesh.setColorAt(id, shirt);
      p.armL.mesh.setColorAt(id, shirt);
      p.armR.mesh.setColorAt(id, shirt);
      p.head.mesh.setColorAt(id, skin);
      p.hair.mesh.setColorAt(id, c.set(HAIR[(id * 5 + (id >> 2)) % HAIR.length]!));
      const trousers = c.set(TROUSERS[id % TROUSERS.length]!);
      p.legL.mesh.setColorAt(id, trousers);
      p.legR.mesh.setColorAt(id, trousers);
    }
    for (const part of Object.values(p)) if (part.mesh.instanceColor) part.mesh.instanceColor.needsUpdate = true;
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

  private put(part: Part, i: number, x: number, y: number, z: number, rx = 0, rz = 0) {
    this.local.makeTranslation(x, y, z);
    if (rx) this.local.multiply(this.rot.makeRotationX(rx));
    if (rz) this.local.multiply(this.rot.makeRotationZ(rz));
    part.mesh.setMatrixAt(i, this.local.premultiply(this.root));
  }

  update(sim: Sim, t: number, dt: number, blend: number) {
    for (const p of sim.people) this.drawPerson(p, t, dt, blend);
    for (let i = 0; i < this.maxBots; i++) {
      const r = sim.robots[i];
      if (r) this.drawRobot(r, i, t, dt, blend);
      else {
        this.shade.setMatrixAt(this.count + i, HIDDEN);
        for (const part of Object.values(this.bots)) part.mesh.setMatrixAt(i, HIDDEN);
      }
    }
    this.shade.instanceMatrix.needsUpdate = true;
    for (const part of [...Object.values(this.people), ...Object.values(this.bots)]) {
      part.mesh.instanceMatrix.needsUpdate = true;
    }
    for (const k of ['body', 'head', 'eye', 'armL', 'armR', 'base'] as const) this.bots[k].mesh.instanceColor!.needsUpdate = true;
  }

  private drawPerson(p: Person, t: number, dt: number, blend: number) {
    const k = this.people;
    const inside = !p.moving && (p.place.id.startsWith('house') || p.place.id.startsWith('flats') || p.place.id.startsWith('shop')
      || p.place.id === 'factory' || p.place.id === 'hall' || p.place.id === 'tower');
    if (p.gone || inside) {
      this.shade.setMatrixAt(p.id, HIDDEN);
      for (const part of Object.values(k)) part.mesh.setMatrixAt(p.id, HIDDEN);
      return;
    }
    const phase = t * 9 + p.id;
    const swing = p.moving ? Math.sin(phase) * 0.65 : 0;
    const cheer = p.activity === 'protest' && !p.moving;
    const bounce = p.moving ? Math.abs(Math.cos(phase)) * 0.05 : cheer ? Math.max(0, Math.sin(t * 6 + p.id)) * 0.14 : 0;
    const small = p.job === 'none' && !p.displaced && p.id % 3 === 0;
    this.setRoot(`p${p.id}`, p, blend, dt, small ? 0.92 : 1.22, bounce);
    this.shade.setMatrixAt(p.id, this.local.makeTranslation(this.pos.x, 0.13, this.pos.z));
    const sad = p.mood < 38 ? 0.2 : 0;
    this.put(k.torso, p.id, 0, 1.12, 0, sad);
    this.put(k.head, p.id, 0, 1.76, sad * 0.6);
    this.put(k.hair, p.id, 0, 1.79, sad * 0.6 - 0.02);
    this.put(k.legL, p.id, -0.13, 0.77, 0, swing);
    this.put(k.legR, p.id, 0.13, 0.77, 0, -swing);
    this.put(k.armL, p.id, -0.36, 1.42, 0, cheer ? -2.7 + Math.sin(t * 6 + p.id) * 0.25 : -swing * 0.9, -0.1);
    const signed = cheer && p.id % 2 === 0;
    this.put(k.armR, p.id, 0.36, 1.42, 0, cheer ? -2.9 : swing * 0.9, 0.1);
    if (signed) this.put(k.sign, p.id, 0.3, 2.5, 0.2, 0, Math.sin(t * 3 + p.id) * 0.12);
    else k.sign.mesh.setMatrixAt(p.id, HIDDEN);
  }

  private readonly paint = {
    helper: { shell: new THREE.Color('#f7f9f8'), trim: new THREE.Color('#38b6a5'), eye: new THREE.Color('#1fd3c1'), scale: 1 },
    worker: { shell: new THREE.Color('#f0a02c'), trim: new THREE.Color('#4a4f57'), eye: new THREE.Color('#fff2b0'), scale: 1.12 },
    enforcer: { shell: new THREE.Color('#2a2e35'), trim: new THREE.Color('#15171b'), eye: new THREE.Color('#ff3b2f'), scale: 1.42 },
  };

  private drawRobot(r: Robot, i: number, t: number, dt: number, blend: number) {
    const k = this.bots;
    const look = this.paint[r.kind];
    this.setRoot(`r${r.id}`, r, blend, dt, look.scale, 0);
    this.shade.setMatrixAt(this.count + i, this.local.makeScale(1.35, 1, 1.35).setPosition(this.pos.x, 0.135, this.pos.z));
    const carry = r.carrying && r.kind === 'worker';
    const sway = r.moving ? Math.sin(t * 7 + r.id) * 0.3 : 0;
    this.put(k.base, i, 0, 0.2, 0);
    this.put(k.body, i, 0, 0.98, 0);
    this.put(k.head, i, 0, 1.82, 0);
    this.put(k.eye, i, 0, 1.85, 0.26);
    this.put(k.armL, i, -0.52, 1.36, 0, carry ? -1.4 : sway);
    this.put(k.armR, i, 0.52, 1.36, 0, carry ? -1.4 : -sway);
    if (carry) this.put(k.crate, i, 0, 1.3, 0.78);
    else k.crate.mesh.setMatrixAt(i, HIDDEN);
    k.body.mesh.setColorAt(i, look.shell);
    k.head.mesh.setColorAt(i, look.shell);
    k.eye.mesh.setColorAt(i, look.eye);
    k.armL.mesh.setColorAt(i, look.trim);
    k.armR.mesh.setColorAt(i, look.trim);
    k.base.mesh.setColorAt(i, look.trim);
  }
}
