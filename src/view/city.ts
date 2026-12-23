import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HOME_BACK_Z, HOME_FRONT_Z, HOME_X, SHOP_X, SQUARE } from '../sim/layout.ts';
import type { Mover } from '../sim/sim.ts';
import type { OptionIndex } from '../sim/decisions.ts';
import { mixTones, smooth, toColors, type Tones } from './look.ts';
import { createRng } from '../sim/rng.ts';

type Mat = THREE.MeshStandardMaterial;

/** Builds the district out of simple shapes and changes its look as hope rises or falls. */
export class City {
  readonly group = new THREE.Group();
  private readonly tinted: { mat: Mat; tones: [THREE.Color, THREE.Color, THREE.Color]; glow?: boolean }[] = [];
  private readonly batches = new Map<Mat, THREE.BufferGeometry[]>();
  /** Objects that grow in or shrink away as hope moves from `from` to `to`. */
  private readonly props: { obj: THREE.Object3D; from: number; to: number }[] = [];
  private readonly plots: THREE.Group[] = [];
  private readonly plotSize = [0, 0, 0];
  private readonly tents: THREE.Object3D[] = [];
  private readonly tentSize: number[] = [];
  private readonly cars: { obj: THREE.Object3D; axis: 'x' | 'z'; lane: number; speed: number; now: number; pos: number }[] = [];
  private readonly smoke: THREE.InstancedMesh;
  private readonly drones: THREE.Group[] = [];
  private droneSize = 0;
  private trees!: { crown: THREE.InstancedMesh; spots: { x: number; z: number; s: number; r: number }[] };
  private readonly crownTones = toColors(['#7d6a45', '#5f9150', '#47ad55']);
  private treeHope = -1;
  private readonly screen: { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; text: string };
  private water!: THREE.Mesh;
  private lampMat!: Mat;

  constructor() {
    const m = this.mats();
    this.ground(m);
    this.homes(m);
    this.shops(m);
    this.factory(m);
    this.square(m);
    this.hall(m);
    this.buildPlots(m);
    this.street(m);
    this.backdrop(m);
    this.screen = this.buildScreen(m);
    this.buildTrees();
    this.buildTents();
    this.buildCars();
    this.buildDrones();
    this.smoke = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshStandardMaterial({ color: '#6d6a66', transparent: true, opacity: 0.42, depthWrite: false, roughness: 1 }),
      28,
    );
    this.smoke.frustumCulled = false;
    this.group.add(this.smoke);
    for (const [mat, geos] of this.batches) {
      const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  // ---------- materials ----------

  private tone(tones: Tones, opts: THREE.MeshStandardMaterialParameters = {}, glow = false): Mat {
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, ...opts });
    this.tinted.push({ mat, tones: toColors(tones), glow });
    return mat;
  }

  private mats() {
    return {
      grass: this.tone(['#77704f', '#86ab62', '#74bd5c']),
      road: this.tone(['#3f3f40', '#565b61', '#646b73']),
      pave: this.tone(['#77736c', '#b9b6ac', '#d9d2c0']),
      plaza: this.tone(['#837a6e', '#cbbfa8', '#e9d6b2']),
      line: this.tone(['#8a8779', '#e8e6dc', '#ffffff']),
      wallA: this.tone(['#847a6f', '#d9c7a9', '#f4dcae']),
      wallB: this.tone(['#746a66', '#c98f74', '#e99a77']),
      wallC: this.tone(['#6d7376', '#a9bcc4', '#a8d5dc']),
      wallD: this.tone(['#7a766d', '#e3ddd0', '#fdf5e4']),
      roof: this.tone(['#4b4340', '#8f5446', '#b9573f']),
      flat: this.tone(['#4d4c4a', '#7c8086', '#8f979c']),
      trim: this.tone(['#58534d', '#f1ede2', '#ffffff']),
      wood: this.tone(['#54483c', '#8d6b49', '#a97f50']),
      metal: this.tone(['#4a4c4f', '#8b9299', '#a3adb5'], { metalness: 0.35, roughness: 0.5 }),
      factory: this.tone(['#56555a', '#8f9aa5', '#b4c3cb']),
      stripe: this.tone(['#8a6a2c', '#e2a33a', '#ffbf47']),
      glass: this.tone(['#2c3136', '#567d92', '#7fc1d6'], { roughness: 0.25, metalness: 0.2 }),
      window: this.tone(['#22252a', '#6b8fa1', '#ffe3a1'], { roughness: 0.3 }, true),
      awningA: this.tone(['#5b4b46', '#c8553d', '#ef5b3f']),
      awningB: this.tone(['#4b5350', '#3f8f83', '#2fb39c']),
      awningC: this.tone(['#5c5644', '#d9a441', '#ffc145']),
      hall: this.tone(['#6b6660', '#b8735a', '#d97f5c']),
    };
  }

  // ---------- helpers ----------

  private add(geo: THREE.BufferGeometry, mat: Mat, x: number, y: number, z: number, ry = 0, rx = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (rx) g.rotateX(rx);
    if (ry) g.rotateY(ry);
    g.translate(x, y, z);
    const list = this.batches.get(mat);
    if (list) list.push(g);
    else this.batches.set(mat, [g]);
  }

  /** A box standing on height `y`. */
  private box(mat: Mat, w: number, h: number, d: number, x: number, y: number, z: number, ry = 0) {
    this.add(new THREE.BoxGeometry(w, h, d), mat, x, y + h / 2, z, ry);
  }

  private gable(mat: Mat, w: number, h: number, d: number, x: number, y: number, z: number) {
    const s = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, h)]);
    const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false });
    g.rotateY(Math.PI / 2);
    this.add(g, mat, x - w / 2, y, z);
  }

  private solid(color: string, extra: THREE.MeshStandardMaterialParameters = {}) {
    return new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra });
  }

  private mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    return m;
  }

  private prop(obj: THREE.Object3D, from: number, to: number) {
    this.group.add(obj);
    this.props.push({ obj, from, to });
  }

  // ---------- places ----------

  private ground(m: ReturnType<City['mats']>) {
    this.box(m.grass, 260, 1, 220, 0, -1.06, 0);
    this.box(m.road, 260, 0.04, 8, 0, -0.03, 0);
    this.box(m.road, 8, 0.04, 220, 0, -0.03, 0);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        this.box(m.pave, 126, 0.12, 3, sx * 67, -0.02, sz * 5.6);
        this.box(m.pave, 3, 0.12, 103, sx * 5.6, -0.02, sz * 58.6);
      }
    }
    for (let i = -12; i <= 12; i++) {
      if (i === 0) continue;
      this.box(m.line, 3, 0.02, 0.25, i * 10, 0.01, 0);
      this.box(m.line, 0.25, 0.02, 3, 0, 0.01, i * 9);
    }
    for (const s of [-1, 1]) {
      for (let k = -3; k <= 3; k++) {
        this.box(m.line, 1.8, 0.02, 0.6, s * 6.5, 0.012, k * 1.1);
        this.box(m.line, 0.6, 0.02, 1.8, k * 1.1, 0.012, s * 5.4);
      }
    }
  }

  private homes(m: ReturnType<City['mats']>) {
    const walls = [m.wallA, m.wallB, m.wallC, m.wallD];
    HOME_X.forEach((x, i) => {
      const wall = walls[i % 4]!;
      const z = HOME_FRONT_Z;
      this.box(m.pave, 1.6, 0.1, 6, x, 0, -9);
      this.box(wall, 7.4, 4.6, 7, x, 0, z - 0.6);
      this.gable(m.roof, 8.4, 3, 8.2, x, 4.6, z - 0.6);
      this.box(m.wood, 1.3, 2.3, 0.2, x, 0, z + 3);
      this.box(m.trim, 1.8, 0.2, 0.9, x, 2.5, z + 3.3);
      for (const s of [-1, 1]) this.box(m.window, 1.4, 1.3, 0.15, x + s * 2.4, 1.6, z + 3);
      this.box(m.wood, 0.9, 2.2, 0.9, x + 2.2, 6.1, z - 1.6);

      const bz = HOME_BACK_Z;
      const floors = 3 + (i % 2);
      this.box(walls[(i + 2) % 4]!, 8.4, floors * 3 + 0.6, 8.6, x, 0, bz);
      this.box(m.flat, 8.9, 0.5, 9.1, x, floors * 3 + 0.6, bz);
      this.box(m.metal, 1.8, 1.2, 1.8, x - 2, floors * 3 + 1.1, bz - 1.5);
      this.box(m.wood, 1.6, 2.4, 0.2, x, 0, bz + 4.35);
      for (let f = 0; f < floors; f++) {
        for (const s of [-1, 0, 1]) {
          if (f === 0 && s === 0) continue;
          this.box(m.window, 1.4, 1.4, 0.15, x + s * 2.6, f * 3 + 1.2, bz + 4.33);
          if (f > 0) this.box(m.trim, 1.8, 0.6, 0.7, x + s * 2.6, f * 3 + 0.5, bz + 4.6);
        }
        for (const s of [-1, 1]) {
          for (const k of [-1, 1]) this.box(m.window, 0.15, 1.4, 1.5, x + s * 4.23, f * 3 + 1.2, bz + k * 2);
        }
      }
      // Solar panels and roof gardens appear when things go well.
      const roof = new THREE.Group();
      for (let k = 0; k < 3; k++) {
        const panel = this.mesh(new THREE.BoxGeometry(2, 0.1, 2.4), this.solid('#26456f', { metalness: 0.4, roughness: 0.3 }), -2 + k * 2.3, 0.6, 2);
        panel.rotation.x = 0.35;
        roof.add(panel);
      }
      roof.add(this.mesh(new THREE.BoxGeometry(3.2, 0.5, 2.6), this.solid('#4f9d4d'), 2, 0.2, -2));
      roof.position.set(x, floors * 3 + 1.1, bz);
      this.prop(roof, 0.6, 0.85);

      const boards = new THREE.Group();
      for (const s of [-1, 1]) {
        for (const r of [0.35, -0.3]) {
          const b = this.mesh(new THREE.BoxGeometry(1.9, 0.28, 0.1), this.solid('#6d5a44'), s * 2.4, 2.25 + r * 0.6, 0);
          b.rotation.z = r;
          boards.add(b);
        }
      }
      boards.position.set(x, 0, z + 3.15);
      if (i % 2 === 1) this.prop(boards, 0.4, 0.12);

      const flowers = new THREE.Group();
      const colors = ['#ff6f61', '#ffd23f', '#ffffff', '#c56cf0'];
      for (let k = 0; k < 10; k++) {
        const side = k < 5 ? -1 : 1;
        flowers.add(this.mesh(new THREE.SphereGeometry(0.28, 6, 5), this.solid(colors[k % 4]!), side * (1.4 + (k % 5) * 0.55), 0.35, 0));
      }
      flowers.position.set(x, 0, z + 3.7);
      this.prop(flowers, 0.55, 0.8);
    });
  }

  private shops(m: ReturnType<City['mats']>) {
    const walls = [m.wallD, m.wallC, m.wallA, m.wallB, m.wallD];
    const awnings = [m.awningA, m.awningB, m.awningC, m.awningA, m.awningB];
    SHOP_X.forEach((x, i) => {
      const h = 5 + (i % 3) * 1.6;
      this.box(walls[i]!, 8.6, h, 9, x, 0, 14.6);
      this.box(m.flat, 9, 0.5, 9.4, x, h, 14.6);
      this.box(m.trim, 8.6, 1, 0.3, x, 3.2, 10);
      this.box(m.window, 2.6, 2, 0.16, x - 2.3, 0.8, 10.05);
      this.box(m.window, 2.6, 2, 0.16, x + 2.3, 0.8, 10.05);
      this.box(m.wood, 1.3, 2.4, 0.18, x, 0, 10.03);
      this.add(new THREE.BoxGeometry(8.4, 0.18, 2.2), awnings[i]!, x, 3.1, 9, 0, -0.25);
      if (h > 6) for (const s of [-1, 0, 1]) this.box(m.window, 1.3, 1.2, 0.16, x + s * 2.6, 4.7, 10.05);

      // Back of the shop: windows, a door and a roof unit.
      for (const s of [-1, 1]) for (let y = 1; y < h - 1.4; y += 2.6) this.box(m.window, 1.5, 1.3, 0.16, x + s * 2.4, y, 19.12);
      this.box(m.wood, 1.3, 2.3, 0.18, x, 0, 19.12);
      this.box(m.metal, 2.2, 1, 1.6, x - 1.8, h + 0.5, 16);
      this.box(m.trim, 1, 0.7, 1, x + 2.4, h + 0.5, 13);

      const cafe = new THREE.Group();
      for (const s of [-1, 1]) {
        const top = this.mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.1, 12), this.solid('#fffaf0'), s * 2.6, 0.95, 0);
        const leg = this.mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.9, 6), this.solid('#555b60'), s * 2.6, 0.45, 0);
        const shade = this.mesh(new THREE.ConeGeometry(1.35, 0.6, 8), this.solid(i % 2 ? '#ff8a5b' : '#36b8a4'), s * 2.6, 2.6, 0);
        const pole = this.mesh(new THREE.CylinderGeometry(0.05, 0.05, 2, 6), this.solid('#ece7da'), s * 2.6, 1.6, 0);
        cafe.add(top, leg, shade, pole);
      }
      cafe.position.set(x, 0, 7.8);
      this.prop(cafe, 0.55, 0.78);

      const shutter = new THREE.Group();
      shutter.add(this.mesh(new THREE.BoxGeometry(7.6, 2.6, 0.12), this.solid('#5a5753', { metalness: 0.3 }), 0, 1.4, 0));
      for (let k = 0; k < 5; k++) shutter.add(this.mesh(new THREE.BoxGeometry(7.6, 0.06, 0.16), this.solid('#3d3b39'), 0, 0.5 + k * 0.5, 0.02));
      shutter.position.set(x, 0, 10.25);
      if (i !== 1) this.prop(shutter, 0.42 - i * 0.05, 0.14);
    });

    const litter = new THREE.Group();
    const rng = createRng(3);
    for (let k = 0; k < 60; k++) {
      const side = rng() < 0.5 ? -1 : 1;
      const bit = this.mesh(new THREE.BoxGeometry(0.3 + rng() * 0.5, 0.12, 0.3 + rng() * 0.4), this.solid(['#a69f92', '#6d665c', '#8d8068'][k % 3]!), (rng() - 0.5) * 110, 0.1, side * (3.4 + rng() * 4));
      bit.rotation.y = rng() * 3;
      litter.add(bit);
    }
    this.prop(litter, 0.42, 0.1);
  }

  private factory(m: ReturnType<City['mats']>) {
    this.box(m.pave, 34, 0.08, 8, 25, 0, -10.5);
    this.box(m.factory, 32, 8, 16, 25, 0, -23);
    for (let k = 0; k < 4; k++) {
      const s = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(8, 0), new THREE.Vector2(8, 3)]);
      const g = new THREE.ExtrudeGeometry(s, { depth: 16, bevelEnabled: false });
      this.add(g, m.metal, 9 + k * 8, 8, -31);
      this.box(m.window, 0.12, 2, 14, 17.05 + k * 8, 8.5, -23);
    }
    this.box(m.stripe, 32.1, 0.7, 16.1, 25, 5.8, -23);
    this.box(m.glass, 7, 4.2, 0.2, 18, 0, -14.95);
    for (const x of [27, 35]) this.box(m.metal, 5.6, 4.6, 0.2, x, 0, -14.95);
    for (const x of [33, 38]) {
      this.add(new THREE.CylinderGeometry(1, 1.4, 17, 14), m.metal, x, 8.5, -33);
      this.add(new THREE.CylinderGeometry(1.08, 1.12, 1, 14), m.stripe, x, 15.4, -33);
    }
    for (let k = 0; k < 6; k++) this.box(k % 2 ? m.wood : m.stripe, 1.5, 1.5, 1.5, 28 + (k % 3) * 1.8, k > 2 ? 1.5 : 0, -9.2);

    // Fence and checkpoint around the gate when the city turns grim.
    const fence = new THREE.Group();
    const post = this.solid('#3b3e42', { metalness: 0.4 });
    for (let k = 0; k <= 16; k++) {
      const x = 8 + k * 2.1;
      if (Math.abs(x - 18) < 2.4) continue;
      fence.add(this.mesh(new THREE.BoxGeometry(0.14, 2.6, 0.14), post, x, 1.3, -7.2));
      if (Math.abs(x + 1.05 - 18) > 3) for (const y of [0.7, 1.5, 2.3]) fence.add(this.mesh(new THREE.BoxGeometry(2.1, 0.07, 0.07), post, x + 1.05, y, -7.2));
    }
    this.prop(fence, 0.42, 0.18);
  }

  private square(m: ReturnType<City['mats']>) {
    const [cx, cz] = SQUARE;
    this.add(new THREE.CylinderGeometry(15.5, 15.5, 0.12, 40), m.plaza, cx, 0.04, cz);
    this.box(m.plaza, 5, 0.11, 8, 12, 0, 9.4);
    this.add(new THREE.CylinderGeometry(4.2, 4.5, 0.9, 28), m.trim, cx, 0.45, cz);
    this.add(new THREE.CylinderGeometry(0.7, 1, 2.4, 12), m.trim, cx, 1.6, cz);
    this.add(new THREE.CylinderGeometry(1.8, 0.8, 0.4, 16), m.trim, cx, 2.8, cz);
    this.water = this.mesh(new THREE.CylinderGeometry(3.8, 3.8, 0.1, 28), this.tone(['#5b5a47', '#5ea6bd', '#45c3dd'], { roughness: 0.15, metalness: 0.1 }), cx, 0.92, cz);
    this.group.add(this.water);
    const jets = new THREE.Group();
    const spray = new THREE.MeshStandardMaterial({ color: '#dff6ff', transparent: true, opacity: 0.6, roughness: 0.1 });
    jets.add(this.mesh(new THREE.ConeGeometry(0.5, 2.4, 10), spray, 0, 1.2, 0));
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const j = this.mesh(new THREE.ConeGeometry(0.16, 1.4, 6), spray, Math.cos(a) * 2.6, -1.4, Math.sin(a) * 2.6);
      jets.add(j);
    }
    jets.position.set(cx, 3, cz);
    this.prop(jets, 0.3, 0.5);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + 0.2;
      this.box(m.wood, 2.4, 0.5, 0.7, cx + Math.cos(a) * 14, 0, cz + Math.sin(a) * 14, -a + Math.PI / 2);
    }
    const beds = new THREE.Group();
    const colors = ['#ff6f61', '#ffd23f', '#ff9ff3', '#ffffff'];
    for (let k = 0; k < 40; k++) {
      const a = (k / 40) * Math.PI * 2;
      beds.add(this.mesh(new THREE.SphereGeometry(0.34, 6, 5), this.solid(colors[k % 4]!), Math.cos(a) * 5.4, 0.3, Math.sin(a) * 5.4));
    }
    beds.position.set(cx, 0, cz);
    this.prop(beds, 0.52, 0.72);
    // Strings of flags for the good times.
    const flags = new THREE.Group();
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + 0.6;
      const x = Math.cos(a) * 12.5;
      const z = Math.sin(a) * 12.5;
      flags.add(this.mesh(new THREE.CylinderGeometry(0.1, 0.12, 6, 6), this.solid('#f5efe0'), x, 3, z));
      for (let i = 1; i < 9; i++) {
        const t = i / 9;
        const f = this.mesh(new THREE.ConeGeometry(0.34, 0.6, 3), this.solid(colors[(i + k) % 4]!), x * (1 - t), 6 - Math.sin(t * Math.PI) * 1.1 - t * 0.4, z * (1 - t));
        f.rotation.x = Math.PI;
        flags.add(f);
      }
    }
    flags.position.set(cx, 0, cz);
    this.prop(flags, 0.7, 0.92);
  }

  private hall(m: ReturnType<City['mats']>) {
    this.box(m.hall, 10, 6, 17, 47, 0, 21);
    this.gable(m.roof, 11, 3.4, 18, 47, 6, 21);
    this.box(m.trim, 0.3, 3.4, 4.6, 41.9, 0, 20);
    this.box(m.wood, 0.3, 2.8, 2.4, 41.75, 0, 20);
    for (const z of [15, 25, 28]) this.box(m.window, 0.16, 2.2, 1.8, 41.95, 1.8, z);
    for (const s of [-1, 1]) this.add(new THREE.CylinderGeometry(0.28, 0.3, 3.8, 10), m.trim, 40.8, 1.9, 20 + s * 2.1);
    this.box(m.trim, 2.6, 0.4, 5.4, 41, 3.8, 20);
    this.box(m.pave, 5, 0.1, 5, 40, 0, 20);
    this.box(m.pave, 3, 0.1, 9, 38.5, 0, 11);
  }

  /** The plot beside the factory shows who owns the robots. */
  private buildPlots(m: ReturnType<City['mats']>) {
    this.box(m.pave, 14, 0.09, 26, 53, 0, -21);
    const at = (g: THREE.Group) => {
      g.position.set(53, 0, -23);
      g.scale.setScalar(0.001);
      g.visible = false;
      this.group.add(g);
      this.plots.push(g);
    };

    const fund = new THREE.Group();
    fund.add(this.mesh(new THREE.CylinderGeometry(5.6, 5.8, 0.4, 24), this.solid('#efe3c6'), 0, 0.2, 0));
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      fund.add(this.mesh(new THREE.CylinderGeometry(0.22, 0.22, 4, 8), this.solid('#fff8e8'), Math.cos(a) * 4.6, 2.2, Math.sin(a) * 4.6));
    }
    fund.add(this.mesh(new THREE.ConeGeometry(6.2, 2.4, 24), this.solid('#2fb39c'), 0, 5.4, 0));
    fund.add(this.mesh(new THREE.SphereGeometry(1.2, 18, 14), this.solid('#ffc145', { metalness: 0.5, roughness: 0.3 }), 0, 1.7, 0));
    for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
      const p = this.mesh(new THREE.BoxGeometry(3.4, 0.12, 2), this.solid('#26456f', { metalness: 0.4, roughness: 0.3 }), -3.6 + k * 3.7, 1.2, s * 9.5);
      p.rotation.x = 0.5;
      fund.add(p);
    }
    at(fund);

    const shops = new THREE.Group();
    const cols = ['#ef5b3f', '#36a2c9', '#ffc145', '#7bb661'];
    for (let k = 0; k < 4; k++) {
      const x = k % 2 ? 3.1 : -3.1;
      const z = k < 2 ? 4.6 : -4.6;
      shops.add(this.mesh(new THREE.BoxGeometry(5.4, 4 + k * 0.8, 7.6), this.solid(cols[k]!), x, 2 + k * 0.4, z));
      shops.add(this.mesh(new THREE.BoxGeometry(5.8, 0.4, 8), this.solid('#f3eee2'), x, 4.2 + k * 0.8, z));
      shops.add(this.mesh(new THREE.BoxGeometry(3.4, 2.6, 0.2), this.solid('#30424e', { roughness: 0.3 }), x, 1.4, z + 3.85));
    }
    at(shops);

    const tower = new THREE.Group();
    const dark = this.solid('#23262c', { metalness: 0.5, roughness: 0.35 });
    const red = new THREE.MeshStandardMaterial({ color: '#ff3b2f', emissive: '#ff2a1c', emissiveIntensity: 1.5 });
    tower.add(this.mesh(new THREE.BoxGeometry(11, 5, 11), dark, 0, 2.5, 0));
    tower.add(this.mesh(new THREE.BoxGeometry(8, 34, 8), dark, 0, 19, 0));
    tower.add(this.mesh(new THREE.BoxGeometry(5, 7, 5), dark, 0, 39, 0));
    tower.add(this.mesh(new THREE.CylinderGeometry(0.12, 0.2, 9, 6), dark, 0, 47, 0));
    for (let y = 8; y < 36; y += 3) tower.add(this.mesh(new THREE.BoxGeometry(8.1, 0.22, 8.1), this.solid('#5d7285', { metalness: 0.5, roughness: 0.25 }), 0, y, 0));
    for (const s of [-1, 1]) tower.add(this.mesh(new THREE.BoxGeometry(0.4, 30, 0.2), red, s * 2.6, 19, 4.05));
    tower.add(this.mesh(new THREE.BoxGeometry(5.6, 0.5, 0.2), red, 0, 20, 4.06));
    for (let k = 0; k < 9; k++) tower.add(this.mesh(new THREE.BoxGeometry(1.4, 3, 0.4), this.solid('#4c4f55'), -6.6 + k * 1.65, 1.5, 11.6));
    at(tower);
  }

  private street(m: ReturnType<City['mats']>) {
    this.lampMat = new THREE.MeshStandardMaterial({ color: '#fff3cf', emissive: '#ffdd94', emissiveIntensity: 0.4 });
    const lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.34, 10, 8), this.lampMat, 20);
    const mtx = new THREE.Matrix4();
    for (let k = 0; k < 20; k++) {
      const x = -55 + (k % 10) * 12.2;
      const z = k < 10 ? -7 : 7;
      this.add(new THREE.CylinderGeometry(0.09, 0.13, 5, 6), m.metal, x, 2.5, z);
      lamps.setMatrixAt(k, mtx.makeTranslation(x, 5.1, z));
    }
    this.group.add(lamps);
    // Bus shelter
    this.box(m.metal, 5, 0.2, 1.8, -24, 2.7, 7.3);
    this.box(m.glass, 5, 2.4, 0.1, -24, 0.2, 8.1);
    this.box(m.wood, 4, 0.5, 0.6, -24, 0, 7.6);

    const barrier = new THREE.Group();
    for (const x of [-9.4, 9.4]) {
      for (const z of [-2.4, 2.4]) {
        const b = this.mesh(new THREE.BoxGeometry(0.7, 1.1, 2.6), this.solid('#85817a'), x, 0.55, z);
        const s = this.mesh(new THREE.BoxGeometry(0.74, 0.3, 2.64), this.solid('#c23a2b'), x, 0.8, z);
        barrier.add(b, s);
      }
      const post = this.mesh(new THREE.BoxGeometry(0.3, 5.5, 0.3), this.solid('#34373b'), x, 2.75, 7.4);
      const cam = this.mesh(new THREE.BoxGeometry(0.6, 0.5, 1.1), this.solid('#1f2226'), x, 5.4, 6.8);
      const eye = this.mesh(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshStandardMaterial({ color: '#ff3b2f', emissive: '#ff2a1c', emissiveIntensity: 2 }), x, 5.4, 6.2);
      barrier.add(post, cam, eye);
    }
    this.prop(barrier, 0.32, 0.1);
  }

  private backdrop(m: ReturnType<City['mats']>) {
    const rng = createRng(11);
    const mats = [m.wallC, m.flat, m.wallD, m.wallA];
    for (let k = 0; k < 46; k++) {
      const north = k < 24;
      const x = -112 + (k % 24) * 9.8 + rng() * 3;
      const h = 8 + rng() * (north ? 30 : 12);
      const z = north ? -62 - rng() * 26 : 66 + rng() * 22;
      if (Math.abs(x) < 9) continue;
      this.box(mats[k % 4]!, 6 + rng() * 3, h, 6 + rng() * 3, x, 0, z);
      if (north) for (let y = 2.5; y < h - 1; y += 3) this.box(m.window, 5, 1, 0.1, x, y, z + 4.55);
    }
  }

  private buildScreen(m: ReturnType<City['mats']>) {
    for (const x of [25.5, 33.5]) this.box(m.metal, 0.5, 6, 0.5, x, 0, 8.6);
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 224;
    const ctx = canvas.getContext('2d')!;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const board = this.mesh(new THREE.BoxGeometry(11.6, 5.1, 0.4), this.solid('#1d2126'), 29.5, 8.2, 8.6);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(11.1, 4.7), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
    face.position.set(0, 0, -0.22);
    face.rotation.y = Math.PI;
    board.add(face);
    const back = face.clone();
    back.position.z = 0.22;
    back.rotation.set(0, 0, 0);
    board.add(back);
    this.group.add(board);
    return { ctx, tex, text: '' };
  }

  setScreen(lines: string[], ink: string, ground: string) {
    const key = lines.join('|') + ink + ground;
    if (key === this.screen.text) return;
    this.screen.text = key;
    const { ctx, tex } = this.screen;
    ctx.fillStyle = ground;
    ctx.fillRect(0, 0, 512, 224);
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((line, i) => {
      let size = i === 0 ? 58 : 38;
      do ctx.font = `700 ${size--}px "Barlow Semi Condensed", "Arial Narrow", sans-serif`;
      while (ctx.measureText(line).width > 470 && size > 12);
      ctx.fillText(line, 256, lines.length === 1 ? 112 : 78 + i * 74);
    });
    tex.needsUpdate = true;
  }

  private buildTrees() {
    const rng = createRng(5);
    const spots: { x: number; z: number; s: number; r: number }[] = [];
    const put = (x: number, z: number) => spots.push({ x, z, s: 0.85 + rng() * 0.5, r: rng() * 6 });
    for (const x of [-58, -52.6, -41.5, -30.5, -8.6]) put(x, -9);
    for (const x of [-58, -8.4]) for (const z of [-20, -28, -40]) put(x, z);
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2 + 0.1;
      const x = SQUARE[0] + Math.cos(a) * 18.5;
      const z = SQUARE[1] + Math.sin(a) * 18.5;
      if (z > 34 || (x < 16 && z < 14) || (x > 36 && z < 27)) continue;
      put(x, z);
    }
    for (let k = 0; k < 9; k++) put(-54 + k * 5.4, 23 + rng() * 5);
    for (let k = 0; k < 40; k++) put(-100 + rng() * 200, k % 2 ? -50 - rng() * 8 : 50 + rng() * 10);
    for (const x of [56, 62]) put(x, 8.8);
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.26, 2.4, 6), this.solid('#6d5138'), spots.length);
    const crownGeo = mergeGeometries([
      new THREE.IcosahedronGeometry(1.7, 1).translate(0, 0, 0),
      new THREE.IcosahedronGeometry(1.2, 1).translate(0.9, 0.7, 0.4),
      new THREE.IcosahedronGeometry(1.1, 1).translate(-0.8, 0.9, -0.3),
    ]);
    const crown = new THREE.InstancedMesh(crownGeo, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, flatShading: true }), spots.length);
    const mtx = new THREE.Matrix4();
    spots.forEach((t, i) => trunk.setMatrixAt(i, mtx.makeScale(t.s, t.s, t.s).setPosition(t.x, 1.2 * t.s, t.z)));
    trunk.castShadow = crown.castShadow = true;
    trunk.frustumCulled = crown.frustumCulled = false;
    this.trees = { crown, spots };
    this.group.add(trunk, crown);
  }

  private updateTrees(hope: number) {
    if (Math.abs(hope - this.treeHope) < 0.004) return;
    this.treeHope = hope;
    const o = new THREE.Object3D();
    const c = new THREE.Color();
    const base = mixTones(new THREE.Color(), this.crownTones, hope);
    this.trees.spots.forEach((t, i) => {
      // In a grim city some trees lose almost all their leaves.
      const bare = 1 - smooth(0.05 + (i % 5) * 0.06, 0.3 + (i % 5) * 0.06, hope);
      const s = t.s * (0.8 + hope * 0.45) * (1 - bare * 0.68);
      o.position.set(t.x, 3.2 * t.s, t.z);
      o.rotation.y = t.r;
      o.scale.set(s, s, s);
      o.updateMatrix();
      this.trees.crown.setMatrixAt(i, o.matrix);
      this.trees.crown.setColorAt(i, c.copy(base).offsetHSL(((i % 7) - 3) * 0.008, 0, ((i % 4) - 1.5) * 0.025));
    });
    this.trees.crown.instanceMatrix.needsUpdate = true;
    this.trees.crown.instanceColor!.needsUpdate = true;
  }

  private buildTents() {
    const colors = ['#5f7d8c', '#a86d4a', '#7c8157', '#8b5a5f'];
    for (let i = 0; i < 24; i++) {
      const t = this.mesh(new THREE.ConeGeometry(1.75, 1.9, 4), this.solid(colors[i % 4]!, { flatShading: true }), 10 + (i % 8) * 3.4, 0.95, 38.4 + Math.floor(i / 8) * 4);
      t.rotation.y = Math.PI / 4;
      t.scale.setScalar(0.001);
      t.visible = false;
      this.group.add(t);
      this.tents.push(t);
      this.tentSize.push(0);
    }
  }

  private buildCars() {
    const specs: ['x' | 'z', number, number][] = [['x', 1.9, 9], ['x', -1.9, -8], ['x', 1.9, 9], ['z', 1.9, -7], ['z', -1.9, 7.5]];
    const paint = this.tone(['#33373c', '#4f86a6', '#3fb8a8'], { roughness: 0.4, metalness: 0.2 });
    const glass = this.solid('#1f2c35', { roughness: 0.2 });
    const wheel = this.solid('#1c1d1f');
    specs.forEach(([axis, lane, speed], i) => {
      const g = new THREE.Group();
      g.add(this.mesh(new THREE.BoxGeometry(2, 1.5, 4.6), paint, 0, 1.15, 0));
      g.add(this.mesh(new THREE.BoxGeometry(2.06, 0.62, 3.9), glass, 0, 1.45, 0));
      for (const x of [-0.95, 0.95]) for (const z of [-1.4, 1.4]) {
        const w = this.mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.3, 12), wheel, x, 0.42, z);
        w.rotation.z = Math.PI / 2;
        g.add(w);
      }
      this.group.add(g);
      this.cars.push({ obj: g, axis, lane, speed, now: speed, pos: -100 + i * 47 });
    });
  }

  private buildDrones() {
    const body = this.solid('#24272c', { metalness: 0.4 });
    const light = new THREE.MeshStandardMaterial({ color: '#ff3b2f', emissive: '#ff2a1c', emissiveIntensity: 2.5 });
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      g.add(this.mesh(new THREE.BoxGeometry(1, 0.3, 1), body));
      for (const x of [-0.8, 0.8]) for (const z of [-0.8, 0.8]) g.add(this.mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.06, 12), body, x, 0.12, z));
      g.add(this.mesh(new THREE.SphereGeometry(0.2, 8, 6), light, 0, -0.22, 0));
      g.visible = false;
      this.group.add(g);
      this.drones.push(g);
    }
  }

  // ---------- every frame ----------

  update(t: number, dt: number, cityDt: number, hope: number, ownership: OptionIndex | null, tentSlots: ReadonlySet<number>, evening: number, walkers: { people: readonly Mover[]; robots: readonly Mover[] }) {
    for (const { mat, tones, glow } of this.tinted) {
      mixTones(mat.color, tones, hope);
      if (glow) {
        mat.emissive.set('#ffca6b');
        mat.emissiveIntensity = (0.05 + evening * 0.75) * (0.25 + hope);
      }
    }
    this.lampMat.emissiveIntensity = 0.2 + evening * 1.6;
    for (const p of this.props) {
      const s = smooth(0, 1, (hope - p.from) / (p.to - p.from));
      p.obj.visible = s > 0.01;
      p.obj.scale.set(1, Math.max(0.01, s), 1);
    }
    this.updateTrees(hope);

    const ease = Math.min(1, dt * 1.6);
    this.plots.forEach((g, i) => {
      const s = (this.plotSize[i]! += ((ownership === i ? 1 : 0) - this.plotSize[i]!) * ease);
      g.visible = s > 0.01;
      g.scale.set(1, Math.max(0.01, s), 1);
    });
    this.tents.forEach((o, i) => {
      const s = (this.tentSize[i]! += ((tentSlots.has(i) ? 1 : 0) - this.tentSize[i]!) * ease * 1.5);
      o.visible = s > 0.02;
      o.scale.setScalar(Math.max(0.01, s));
      o.position.y = 0.95 * s;
    });

    for (const c of this.cars) {
      // Cars wait for anyone on the road ahead, and for the car in front.
      const ahead = (along: number, across: number, reach: number) => {
        const d = (along - c.pos) * Math.sign(c.speed);
        return d > 0.5 && d < reach && Math.abs(across - c.lane) < 2;
      };
      const onRoad = (w: Mover) => w.moving && (c.axis === 'x' ? ahead(w.x, w.z, 5.5) : ahead(w.z, w.x, 5.5));
      const blocked = walkers.people.some(onRoad) || walkers.robots.some(onRoad)
        || this.cars.some((o) => o !== c && o.axis === c.axis && ahead(o.pos, o.lane, 8));
      c.now += ((blocked ? 0 : c.speed) - c.now) * Math.min(1, cityDt * 5);
      c.pos += c.now * cityDt;
      if (Math.abs(c.pos) > 110) c.pos = -Math.sign(c.speed) * 110;
      const s = Math.sign(c.speed);
      if (c.axis === 'x') { c.obj.position.set(c.pos, 0, c.lane); c.obj.rotation.y = s * Math.PI / 2; }
      else { c.obj.position.set(c.lane, 0, c.pos); c.obj.rotation.y = s > 0 ? 0 : Math.PI; }
    }

    const o = new THREE.Object3D();
    const thick = 0.35 + (1 - hope) * 1.25;
    for (let i = 0; i < 28; i++) {
      const life = (t * 0.09 + i / 14) % 1;
      const amount = hope > 0.85 ? 0 : 1;
      o.position.set((i < 14 ? 33 : 38) + life * 12 + Math.sin(i * 2.1) * life * 2, 17.5 + life * 15, -33 - life * 3);
      o.scale.setScalar(Math.max(0.001, amount * thick * (0.7 + life * 2.6) * (1 - life * life)));
      o.updateMatrix();
      this.smoke.setMatrixAt(i, o.matrix);
    }
    this.smoke.instanceMatrix.needsUpdate = true;

    this.droneSize += ((ownership === 2 && hope < 0.36 ? 1 : 0) - this.droneSize) * ease;
    this.drones.forEach((g, i) => {
      g.visible = this.droneSize > 0.02;
      const a = t * 0.35 + i * 1.6;
      g.position.set((i % 2 ? 22 : -20) + Math.cos(a) * 17, 13 + Math.sin(t * 1.3 + i) * 1.2, (i % 2 ? 20 : -4) + Math.sin(a) * 13);
      g.scale.setScalar(Math.max(0.01, this.droneSize * 1.3));
    });
    this.water.position.y = 0.92 + Math.sin(t * 2) * 0.015;
  }
}
