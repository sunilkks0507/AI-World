/** Where things stand in the district. The simulation walks these paths, the 3D view builds on them. */
export type Pt = readonly [x: number, z: number];

export interface Place {
  id: string;
  door: Pt;
  /** Path from the door out to the pavement beside the main road. */
  out: readonly Pt[];
}

export const LANE = 5.4;
export const CROSSINGS = [-56, -6.5, 6.5, 57] as const;

const place = (id: string, ...points: Pt[]): Place => ({ id, door: points[0]!, out: points });

export const HOME_X = [-14, -25, -36, -47] as const;
/** Taller flats east of the factory, near the offices. */
export const EAST_X = [66, 78] as const;
export const HOME_FRONT_Z = -16;
export const HOME_BACK_Z = -33;
export const SHOP_X = [-12, -21.5, -31, -40.5, -50] as const;
export const SQUARE: Pt = [22, 24];
export const PARK: Pt = [-80, 27];
export const HOSPITAL_X = -78;
export const DATA_X = 100;
export const OFFICE_X = [63, 76, 89] as const;
export const TENTS = 40;
export const TENTS_PER_ROW = 10;

export const HOMES: readonly Place[] = [
  ...HOME_X.map((x, i) => place(`house-${i}`, [x, -11.5], [x, -LANE])),
  ...HOME_X.map((x, i) => place(`flats-${i}`, [x, -27.5], [x + 5.5, -27.5], [x + 5.5, -LANE])),
  ...EAST_X.map((x, i) => place(`flats-east-${i}`, [x, -13.5], [x, -LANE])),
];
export const SHOPS: readonly Place[] = SHOP_X.map((x, i) => place(`shop-${i}`, [x, 9.2], [x, LANE]));
export const FACTORY: Place = place('factory', [18, -12.5], [18, -LANE]);
export const HALL: Place = place('hall', [40.2, 20], [38.5, 12], [38.5, LANE]);
export const TOWER: Place = place('tower', [46, -12.5], [46, -LANE]);
export const HOSPITAL: Place = place('hospital', [HOSPITAL_X, -13.5], [HOSPITAL_X, -LANE]);
export const DATA_CENTRE: Place = place('data', [DATA_X, -12.5], [DATA_X, -LANE]);
export const OFFICES: readonly Place[] = OFFICE_X.map((x, i) => place(`office-${i}`, [x, 10.6], [x, LANE]));
export const EXIT: Place = place('exit', [-112, LANE]);

/** A standing spot in the square, reached through its north-west entrance. */
export function squareSpot(x: number, z: number): Place {
  return place('square', [x, z], [12, 12], [12, LANE]);
}

/** A spot beside the lake, reached through the park gate. */
export function parkSpot(angle: number, radius: number): Place {
  return place('park', [PARK[0] + Math.cos(angle) * radius, PARK[1] + Math.sin(angle) * radius], [-66, 12], [-66, LANE]);
}

/** Where an enforcement robot or guide stands beside the road. */
export const post = (x: number, side: 1 | -1): Place => place('post', [x, side * LANE]);

/** Tents stand along the south edge of the square. */
export function tentSpot(i: number): Place {
  const x = 8 + (i % TENTS_PER_ROW) * 3.4;
  const z = 41 + Math.floor(i / TENTS_PER_ROW) * 4;
  return place('tent', [x, z - 1.4], [6.4, 30], [12, 12], [12, LANE]);
}

/** Places where people stand in the open, so moving within them is a straight walk. */
const OPEN = new Set(['square', 'tent', 'park']);

/** Walk out of one place, along the pavement, over a crossing if needed, and into the other. */
export function route(from: Place, to: Place): Pt[] {
  if (from.id === to.id && (OPEN.has(from.id) || from.door === to.door)) return [to.door];
  const a = from.out[from.out.length - 1]!;
  const b = to.out[to.out.length - 1]!;
  const path: Pt[] = [...from.out];
  if (Math.sign(a[1]) !== Math.sign(b[1])) {
    const cost = (c: number) => Math.abs(a[0] - c) + Math.abs(b[0] - c);
    const cross = CROSSINGS.reduce<number>((best, c) => (cost(c) < cost(best) ? c : best), CROSSINGS[0]);
    path.push([cross, a[1]], [cross, b[1]]);
  }
  path.push(...[...to.out].reverse());
  return path;
}
