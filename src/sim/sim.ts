import { createRng, type Rng } from './rng.ts';
import { DECISIONS, clampScore, direction, yearlyDrift, type Decision, type OptionIndex, type Scores } from './decisions.ts';
import { EXIT, FACTORY, HALL, HOMES, SHOPS, TOWER, route, squareSpot, tentSpot, type Place, type Pt } from './layout.ts';

export const STEPS_PER_YEAR = 360;
export const STEPS_PER_DAY = 180;
export const END_YEAR = 6;
export const POPULATION = 50;
const THINK_EVERY = 10;
const STEP_SPEED = 1 / 12;

export type Job = 'factory' | 'shop' | 'care' | 'owner' | 'business' | 'none';
export type Activity = 'home' | 'work' | 'shopping' | 'square' | 'learning' | 'helping' | 'protest' | 'speech' | 'left';
export type CharacterId = 'asha' | 'victor';
export type CharacterAction =
  | 'work' | 'retrain' | 'help_neighbours' | 'protest' | 'stay_home'
  | 'run_business' | 'give_speech' | 'meet_workers';

export interface Mover {
  id: number;
  x: number; z: number;
  px: number; pz: number;
  heading: number;
  moving: boolean;
  place: Place;
  path: Pt[];
  speed: number;
}

export interface Person extends Mover {
  name: string;
  character?: CharacterId;
  home: Place;
  tent: number | null;
  job: Job;
  exposed: boolean;
  displaced: boolean;
  learnUntil: number | null;
  savings: number;
  mood: number;
  trust: number;
  bias: number;
  brave: boolean;
  friends: number[];
  activity: Activity;
  protesting: boolean;
  lowMoodYears: number;
  gone: boolean;
  offset: number;
  spot: Place;
  action: CharacterAction | null;
}

export type RobotKind = 'helper' | 'worker' | 'enforcer';
export interface Robot extends Mover {
  kind: RobotKind;
  wait: number;
  carrying: boolean;
}

export interface CityEvent {
  year: number;
  text: string;
  tone: 'good' | 'bad' | 'plain';
}

const NAMES = [
  'Asha', 'Victor', 'Mina', 'Tomas', 'Ngozi', 'Leo', 'Farah', 'Jonas', 'Priya', 'Mateo', 'Yuki', 'Omar', 'Elena', 'Kofi',
  'Ingrid', 'Ravi', 'Lucia', 'Sam', 'Amara', 'Pavel', 'Noor', 'Diego', 'Hana', 'Felix', 'Zuri', 'Ivan', 'Meera', 'Oscar',
  'Leila', 'Arjun', 'Sofia', 'Kwame', 'Nina', 'Tariq', 'Clara', 'Bao', 'Ruth', 'Emil', 'Anika', 'Hugo', 'Salma', 'Theo',
  'Divya', 'Marek', 'Imani', 'Lars', 'Joy', 'Rahul', 'Greta', 'Musa',
];

/** Share of AI-exposed jobs that robots take in the end, and how fast, for each ownership choice. */
const AUTOMATION = [0.5, 0.65, 0.92] as const;
const RAMP_YEARS = 3.5;
/** Extra robots by the end: helpers, workers, enforcers. */
const FLEET: readonly (readonly [number, number, number])[] = [[14, 12, 0], [8, 16, 2], [2, 22, 6]];
const START_FLEET = [4, 6, 0] as const;
/** Yearly savings change for someone without a job: before the decision, then per option. */
const NO_JOB_SAVINGS = [4, -14, -28] as const;
const RETRAIN_CHANCE = [0.85, 0.5, 0.12] as const;

export class Sim {
  readonly seed: number;
  readonly people: Person[];
  readonly robots: Robot[] = [];
  readonly events: CityEvent[] = [];
  scores: Scores = [50, 50, 50, 50, 50];
  tick = 0;
  choices: OptionIndex[] = [];
  pending: Decision | null = null;
  done = false;
  private readonly rng: Rng;
  private readonly seen = new Set<string>();
  private nextRobotId = 0;

  constructor(seed = 7) {
    this.seed = seed;
    this.rng = createRng(seed);
    this.people = this.createPeople();
    START_FLEET.forEach((n, i) => {
      for (let k = 0; k < n; k++) this.addRobot((['helper', 'worker', 'enforcer'] as const)[i]!);
    });
    this.say('AGI arrives. The first ten robots start work in Meridian.', 'plain');
  }

  get year() { return Math.min(END_YEAR, this.tick / STEPS_PER_YEAR); }
  get dayPhase() { return (this.tick % STEPS_PER_DAY) / STEPS_PER_DAY; }
  get ownership(): OptionIndex | null { return this.choices[0] ?? null; }
  get support(): OptionIndex | null { return this.choices[1] ?? null; }
  get direction() { return direction(this.scores); }

  character(id: CharacterId): Person { return this.people[id === 'asha' ? 0 : 1]!; }

  get stats() {
    const here = this.people.filter((p) => !p.gone);
    return {
      residents: here.length,
      left: POPULATION - here.length,
      displaced: here.filter((p) => p.displaced).length,
      newWork: here.filter((p) => p.job === 'business').length,
      protesting: here.filter((p) => p.protesting).length,
      tents: here.filter((p) => p.tent !== null).length,
      robots: this.robots.length,
      mood: here.reduce((sum, p) => sum + p.mood, 0) / Math.max(1, here.length),
    };
  }

  /**
   * Move the city forward one step. Does nothing while a decision is waiting.
   * After the last year people keep living their days, but nothing else changes.
   */
  step(): void {
    if (this.pending) return;
    if (this.done) {
      this.tick++;
      this.moveEveryone();
      return;
    }
    const next = DECISIONS[this.choices.length];
    if (next && this.year >= next.year) {
      this.pending = next;
      return;
    }
    if (this.year >= END_YEAR) {
      this.done = true;
      return;
    }
    this.tick++;
    if (this.tick % STEPS_PER_YEAR === 0) this.scores = yearlyDrift(this.scores);
    if (this.tick % THINK_EVERY === 0) {
      this.updateJobs();
      this.updateFeelings(THINK_EVERY / STEPS_PER_YEAR);
      this.updateFleet();
      this.noteEvents();
    }
    this.moveEveryone();
  }

  private moveEveryone() {
    for (const p of this.people) if (!p.gone) this.updatePerson(p);
    for (const r of this.robots) this.updateRobot(r);
  }

  choose(option: OptionIndex): void {
    const decision = this.pending;
    if (!decision) throw new Error('No decision is waiting');
    const picked = decision.options[option];
    this.scores = this.scores.map((s, i) => clampScore(s + picked.effects[i]!)) as Scores;
    this.choices.push(option);
    this.pending = null;
    this.say(picked.result, option === 2 ? 'bad' : option === 0 ? 'good' : 'plain');
  }

  /** What a main character is allowed to do right now. The AI may only pick from this list. */
  allowedActions(id: CharacterId): CharacterAction[] {
    if (id === 'victor') return ['run_business', 'give_speech', 'meet_workers', 'stay_home'];
    const asha = this.character('asha');
    if (!asha.displaced) return ['work', 'protest'];
    const options: CharacterAction[] = ['protest', 'help_neighbours', 'stay_home'];
    if (this.support === 0 || this.support === 1) options.unshift('retrain');
    return options;
  }

  /** Returns false, and changes nothing, if the action is not allowed. */
  setAction(id: CharacterId, action: CharacterAction): boolean {
    if (!this.allowedActions(id).includes(action)) return false;
    this.character(id).action = action;
    return true;
  }

  private say(text: string, tone: CityEvent['tone']) {
    this.events.push({ year: this.year, text, tone });
  }

  private once(key: string, when: boolean, text: string, tone: CityEvent['tone']) {
    if (!when || this.seen.has(key)) return;
    this.seen.add(key);
    this.say(text, tone);
  }

  private createPeople(): Person[] {
    const r = this.rng;
    return NAMES.map((name, id) => {
      // 30 of 50 residents (60%) hold jobs that AI can affect.
      const job: Job = id === 1 ? 'owner' : id < 22 ? 'factory' : id < 32 ? 'shop' : id < 42 ? 'care' : 'none';
      const exposed = job === 'factory' || (job === 'shop' && id < 29) || (job === 'care' && id < 35);
      const home = HOMES[id === 1 ? 0 : Math.floor(r() * HOMES.length)]!;
      const angle = r() * Math.PI * 2;
      const radius = 6 + r() * 7;
      const friends = new Set<number>();
      while (friends.size < 4) {
        const f = Math.floor(r() * NAMES.length);
        if (f !== id) friends.add(f);
      }
      const jitter = r() * 1.6 - 0.8;
      return {
        id, name, home, job, exposed,
        ...(id === 0 ? { character: 'asha' as const } : id === 1 ? { character: 'victor' as const } : {}),
        x: home.door[0] + jitter, z: home.door[1], px: home.door[0] + jitter, pz: home.door[1],
        heading: 0, moving: false, place: home, path: [], speed: 6 + r() * 2.2,
        tent: null, displaced: false, learnUntil: null,
        savings: id === 1 ? 100 : 40 + r() * 35, mood: 52 + r() * 16, trust: 44 + r() * 14, bias: id === 1 ? 35 : r() * 24 - 12,
        brave: id === 0 || r() < 0.3, friends: [...friends],
        activity: 'home' as Activity, protesting: false, lowMoodYears: 0, gone: false,
        offset: r() * 0.12, spot: squareSpot(22 + Math.cos(angle) * radius, 24 + Math.sin(angle) * radius), action: null,
      };
    });
  }

  private rolloutProgress() {
    if (this.ownership === null) return 0;
    return Math.min(1, Math.max(0, (this.year - DECISIONS[0]!.year) / RAMP_YEARS));
  }

  private updateJobs() {
    if (this.ownership === null) return;
    const exposed = this.people.filter((p) => p.exposed);
    const target = Math.floor(exposed.length * AUTOMATION[this.ownership]! * this.rolloutProgress());
    // Factory jobs go first, starting near the top of the list, so Asha is among the early ones.
    for (let i = 0; i < target; i++) {
      const p = exposed[i]!;
      if (p.displaced || p.job === 'business' || p.gone) continue;
      p.displaced = true;
      p.job = 'none';
      if (p.action === 'work') p.action = null;
    }
    if (this.support === null) return;
    for (const p of this.people) {
      if (!p.displaced || p.gone) continue;
      if (p.learnUntil === null) {
        p.learnUntil = this.rng() < RETRAIN_CHANCE[this.support]! ? this.year + 0.8 + this.rng() * 1.2 : Infinity;
      } else if (this.year >= p.learnUntil) {
        p.displaced = false;
        p.job = 'business';
        if (p.action === 'retrain') p.action = null;
      }
    }
  }

  private updateFeelings(years: number) {
    const [trust, , , , wellbeing] = this.scores;
    const lean = Math.min(1, years * 1.6);
    for (const p of this.people) {
      if (p.gone) continue;
      const noJob = NO_JOB_SAVINGS[this.support ?? 1]!;
      let income = p.displaced ? noJob : p.job === 'none' ? 0 : 5;
      if (this.ownership === 0) income += 5;
      if (this.ownership === 2 && p.job !== 'owner') income -= 4;
      p.savings = clampScore(p.savings + income * years);

      const supported = p.displaced && (this.support === 0 || (this.support === 1 && p.learnUntil !== Infinity));
      const purpose = p.job !== 'none' ? 15 : supported ? 10 : p.displaced ? -14 : 9;
      const friends = p.friends.map((f) => this.people[f]!).filter((f) => !f.gone);
      const friendMood = friends.reduce((s, f) => s + f.mood, 0) / Math.max(1, friends.length) || 50;
      const mood = wellbeing * 0.6 + p.savings * 0.25 + purpose + (friendMood - 50) * 0.25;
      p.mood = clampScore(p.mood + (mood - p.mood) * lean);
      const trustGoal = trust + p.bias - (p.displaced && !supported ? 12 : 0);
      p.trust = clampScore(p.trust + (trustGoal - p.trust) * lean);

      const angryFriend = friends.some((f) => f.protesting);
      if (!p.protesting) p.protesting = p.job !== 'owner' && p.mood < 42 && p.trust < 45 && (p.brave || angryFriend);
      else if (p.mood > 48) p.protesting = false;

      if (p.savings <= 3 && p.displaced && p.tent === null) {
        const used = new Set(this.people.map((q) => q.tent));
        let slot = 0;
        while (used.has(slot)) slot++;
        p.tent = slot;
      } else if (p.tent !== null && p.savings > 15) {
        p.tent = null;
      }

      p.lowMoodYears = p.mood < 22 ? p.lowMoodYears + years : 0;
      // Main characters stay, so their stories can be followed to the end.
      if (p.lowMoodYears > 1.2 && !p.character && p.activity !== 'left') {
        p.activity = 'left';
        p.protesting = false;
        this.send(p, EXIT);
      }
    }
  }

  private addRobot(kind: RobotKind) {
    const [x, z] = FACTORY.door;
    this.robots.push({
      id: this.nextRobotId++, kind, x, z, px: x, pz: z, heading: 0, moving: false,
      place: FACTORY, path: [], speed: kind === 'enforcer' ? 4 : 5.5, wait: Math.floor(this.rng() * 60), carrying: false,
    });
  }

  private updateFleet() {
    if (this.ownership === null) return;
    const goal = FLEET[this.ownership]!;
    (['helper', 'worker', 'enforcer'] as const).forEach((kind, i) => {
      const start = START_FLEET[i]!;
      const want = Math.round(start + (goal[i]! - start) * this.rolloutProgress());
      const have = this.robots.filter((r) => r.kind === kind);
      if (have.length < want) this.addRobot(kind);
      else if (have.length > want) this.robots.splice(this.robots.indexOf(have[have.length - 1]!), 1);
    });
  }

  private noteEvents() {
    const s = this.stats;
    const lost = this.people.filter((p) => p.exposed && p.job !== 'factory' && p.job !== 'shop' && p.job !== 'care').length;
    this.once('first-loss', lost >= 1, 'Robots replace the first workers at the factory. Asha is one of them.', 'bad');
    this.once('ten-lost', lost >= 10, 'Ten residents have now lost their jobs to robots.', 'bad');
    this.once('twenty-lost', lost >= 20, 'Twenty jobs are gone. The factory floor is almost all robots.', 'bad');
    this.once('protest', s.protesting >= 3, 'A protest starts in the square. People without work say nobody asked them.', 'bad');
    this.once('big-protest', s.protesting >= 15, 'The protest fills the square.', 'bad');
    this.once('tent', s.tents >= 1, 'The first family runs out of savings and moves into a tent by the square.', 'bad');
    this.once('new-work', s.newWork >= 3, 'Three people finish retraining and open small businesses.', 'good');
    this.once('new-work-2', s.newWork >= 9, 'Nine new businesses now trade in the district.', 'good');
    this.once('left', s.left >= 1, 'The first residents pack up and leave the city.', 'bad');
    this.once('enforcers', this.robots.some((r) => r.kind === 'enforcer'), 'Enforcement robots begin patrolling the streets.', this.ownership === 2 ? 'bad' : 'plain');
    this.once('helpers', this.robots.filter((r) => r.kind === 'helper').length >= 10, 'Ten helper robots now assist older people, children and patients.', 'good');
  }

  private chooseActivity(p: Person): Activity {
    if (p.activity === 'left') return 'left';
    const phase = (this.dayPhase + p.offset) % 1;
    if (phase > 0.84) return 'home';
    const evening = phase > 0.52;
    if (p.action && !evening) {
      const map: Record<CharacterAction, Activity> = {
        work: 'work', retrain: 'learning', help_neighbours: 'helping', protest: 'protest', stay_home: 'home',
        run_business: 'work', give_speech: 'speech', meet_workers: 'square',
      };
      return map[p.action];
    }
    if (p.protesting) return 'protest';
    if (evening) return p.savings > 35 && p.id % 2 === 0 ? 'shopping' : p.mood > 42 ? 'square' : 'home';
    if (p.job !== 'none') return 'work';
    if (p.displaced && p.learnUntil !== null && p.learnUntil !== Infinity) return 'learning';
    return p.id % 3 === 0 || p.mood < 40 ? 'home' : 'square';
  }

  private destination(p: Person, a: Activity): Place {
    const home = p.tent !== null ? tentSpot(p.tent) : p.home;
    switch (a) {
      case 'left': return EXIT;
      case 'home': return home;
      case 'work':
        if (p.job === 'owner') return this.ownership === 2 ? TOWER : FACTORY;
        if (p.job === 'factory') return FACTORY;
        if (p.job === 'care') return HALL;
        return SHOPS[p.id % SHOPS.length]!;
      case 'shopping': return SHOPS[(p.id * 3) % SHOPS.length]!;
      case 'learning':
      case 'helping': return HALL;
      default: return p.spot;
    }
  }

  private updatePerson(p: Person) {
    if (this.tick % 5 === p.id % 5) {
      p.activity = this.chooseActivity(p);
      const goal = this.destination(p, p.activity);
      if (goal.id !== p.place.id || goal.door !== p.place.door) this.send(p, goal);
    }
    this.move(p);
    if (p.activity === 'left' && !p.moving) p.gone = true;
  }

  private updateRobot(r: Robot) {
    this.move(r);
    if (r.moving || r.wait-- > 0) return;
    r.wait = 10 + Math.floor(this.rng() * 50);
    const pick = <T>(list: readonly T[]) => list[Math.floor(this.rng() * list.length)]!;
    let goal: Place;
    if (r.kind === 'worker') {
      r.carrying = r.place.id === 'factory';
      goal = r.carrying ? pick(SHOPS) : FACTORY;
    } else if (r.kind === 'helper') {
      goal = this.ownership === 2 ? pick([TOWER, FACTORY]) : pick([HALL, squareSpot(16 + this.rng() * 12, 18 + this.rng() * 12), ...HOMES]);
    } else {
      goal = pick([FACTORY, TOWER, squareSpot(11 + this.rng() * 22, 11.5), SHOPS[0]!, SHOPS[2]!]);
    }
    this.send(r, goal);
  }

  private send(m: Mover, goal: Place) {
    // Turning back mid-walk: start from the nearest pavement instead of jumping to the old door.
    if (m.path.length > 0) {
      const via: Place = { id: 'walking', door: [m.x, m.z], out: this.exitFrom(m) };
      m.path = route(via, goal);
    } else {
      m.path = route({ ...m.place, out: [[m.x, m.z], ...m.place.out.slice(1)] }, goal);
    }
    m.place = goal;
  }

  private exitFrom(m: Mover): Pt[] {
    const lane = Math.abs(m.z) <= 5.5;
    if (lane) return [[m.x, m.z], [m.x, m.z < 0 ? -5.4 : 5.4]];
    // Still inside a block: finish the walk to its pavement first.
    const rest: Pt[] = [];
    const inbound = [...m.place.out].reverse();
    const heading = m.path[0]!;
    const i = inbound.findIndex((q) => q[0] === heading[0] && q[1] === heading[1]);
    if (i > 0) for (let k = i - 1; k >= 0; k--) rest.push(inbound[k]!);
    else for (const q of m.path) { rest.push(q); if (Math.abs(q[1]) <= 5.5) break; }
    return [[m.x, m.z], ...rest];
  }

  private move(m: Mover) {
    m.px = m.x;
    m.pz = m.z;
    let left = m.speed * STEP_SPEED;
    m.moving = m.path.length > 0;
    while (left > 0 && m.path.length > 0) {
      const [tx, tz] = m.path[0]!;
      const dx = tx - m.x;
      const dz = tz - m.z;
      const d = Math.hypot(dx, dz);
      if (d > 1e-6) m.heading = Math.atan2(dx, dz);
      if (d <= left) {
        m.x = tx; m.z = tz;
        left -= d;
        m.path.shift();
      } else {
        m.x += (dx / d) * left;
        m.z += (dz / d) * left;
        left = 0;
      }
    }
  }
}

/** Rebuild the city up to its next decision (or the end) from the choices made so far. */
export function replay(seed: number, choices: readonly OptionIndex[]): Sim {
  const sim = new Sim(seed);
  for (const c of choices) {
    while (!sim.pending) sim.step();
    sim.choose(c);
  }
  return sim;
}

export function runToEnd(sim: Sim): Sim {
  while (!sim.done && !sim.pending) sim.step();
  return sim;
}
