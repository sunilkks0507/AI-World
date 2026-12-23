import { BODIES, opinionOf, type BodyId, type CharacterAction, type CharacterId } from './cast.ts';
import { createRng, type Rng } from './rng.ts';
import { END_YEAR, Ledger, clampScore, direction, inTrouble, type Decision, type DecisionId, type OptionIndex } from './decisions.ts';
import {
  DATA_CENTRE, EXIT, FACTORY, HALL, HOMES, HOSPITAL, OFFICES, SHOPS, TENTS, TOWER, parkSpot, post, route, squareSpot, tentSpot,
  type Place, type Pt,
} from './layout.ts';

export { END_YEAR };
export const STEPS_PER_YEAR = 360;
export const STEPS_PER_DAY = 240;
export const POPULATION = 200;
const THINK_EVERY = 10;
export const STEP_SPEED = 1 / 6;

export type Job = 'factory' | 'office' | 'shop' | 'care' | 'owner' | 'mayor' | 'journalist' | 'business' | 'none';
export type Activity =
  | 'home' | 'work' | 'shopping' | 'square' | 'park' | 'clinic' | 'learning' | 'helping' | 'protest' | 'speech' | 'investigating' | 'left';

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
  character?: BodyId;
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
  bench: Place;
  shop: number;
  /** Protesters sent home by robots stay away until this year. */
  scaredUntil: number;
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

const FIRST_NAMES = [
  'Mina', 'Tomas', 'Ngozi', 'Leo', 'Farah', 'Jonas', 'Priya', 'Mateo', 'Yuki', 'Omar', 'Elena', 'Kofi',
  'Ingrid', 'Ravi', 'Lucia', 'Sam', 'Amara', 'Pavel', 'Noor', 'Diego', 'Hana', 'Felix', 'Zuri', 'Ivan', 'Meera', 'Oscar',
  'Leila', 'Arjun', 'Sofia', 'Kwame', 'Nina', 'Tariq', 'Clara', 'Bao', 'Ruth', 'Emil', 'Anika', 'Hugo', 'Salma', 'Theo',
  'Divya', 'Marek', 'Imani', 'Lars', 'Joy', 'Rahul', 'Greta', 'Musa',
];

const CHARACTER_NAMES: Record<BodyId, string> = { asha: 'Asha', victor: 'Victor Hale', rao: 'Mayor Rao', lin: 'Dr. Lin', kabir: 'Kabir' };
const nameOf = (id: number) => {
  const c = BODIES[id];
  if (c) return CHARACTER_NAMES[c];
  const n = id - BODIES.length;
  return `${FIRST_NAMES[n % FIRST_NAMES.length]!} ${'KMSDB'[Math.floor(n / FIRST_NAMES.length)]!}.`;
};

/** Share of AI-exposed jobs that robots take in the end, and how fast, for each ownership choice. */
const AUTOMATION = [0.5, 0.65, 0.92] as const;
const JOB_YEARS = 8;
const FLEET_YEARS = 10;
/** Helpers and workers in the end, for each ownership choice. */
const FLEET: readonly (readonly [number, number])[] = [[50, 34], [36, 48], [10, 76]];
const START_FLEET = [4, 6] as const;
/** Street guides or enforcement robots, for each Year 5 choice. */
const PATROLS = [6, 12, 30] as const;
/** Yearly savings change for someone without a job: before the decision, then per option. */
const NO_JOB_SAVINGS = [4, -14, -28] as const;
const RETRAIN_CHANCE = [0.85, 0.5, 0.12] as const;

export class Sim {
  readonly seed: number;
  readonly people: Person[];
  readonly robots: Robot[] = [];
  readonly events: CityEvent[] = [];
  readonly ledger = new Ledger();
  civicAction: CharacterAction | null = null;
  tick = 0;
  pending: Decision | null = null;
  done = false;
  private readonly rng: Rng;
  private readonly seen = new Set<string>();
  private nextRobotId = 0;
  private patrolsSince = 0;

  constructor(seed = 7) {
    this.seed = seed;
    this.rng = createRng(seed);
    this.people = this.createPeople();
    START_FLEET.forEach((n, i) => {
      for (let k = 0; k < n; k++) this.addRobot(i === 0 ? 'helper' : 'worker');
    });
    this.say('AGI arrives. The first ten robots start work in Meridian.', 'plain');
  }

  get year() { return Math.min(END_YEAR, this.tick / STEPS_PER_YEAR); }
  get dayPhase() { return (this.tick % STEPS_PER_DAY) / STEPS_PER_DAY; }
  get scores() { return this.ledger.scores; }
  get choices(): OptionIndex[] { return this.ledger.made.map((c) => c.option); }
  /** What was picked for a decision, or null if it hasn't come up. */
  pick(id: DecisionId) { return this.ledger.pick(id); }
  /** The new agreement hands the robots back and pays everyone, for as long as it stands. */
  get ownership(): OptionIndex | null { return this.ledger.agreement === 'standing' ? 0 : this.pick('ownership'); }
  get support(): OptionIndex | null { return this.ledger.agreement === 'standing' ? 0 : this.pick('jobs'); }
  get direction() { return direction(this.scores); }
  /** The general strike before the one hard way back. */
  get strike() { return this.year >= 11.5 && this.year < 12.05 && this.pick('restart') === null && inTrouble(this.scores); }
  /** So little freedom that people stop protesting in public. */
  get silenced() { return this.scores[2] < 22 && !this.strike; }

  character(id: BodyId): Person { return this.people[BODIES.indexOf(id)]!; }

  get stats() {
    const here = this.people.filter((p) => !p.gone);
    return {
      residents: here.length,
      left: POPULATION - here.length,
      displaced: here.filter((p) => p.displaced).length,
      newWork: here.filter((p) => p.job === 'business').length,
      protesting: here.filter((p) => p.protesting).length,
      tents: here.filter((p) => p.tent !== null).length,
      officeWorkers: here.filter((p) => p.job === 'office').length,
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
    this.pending = this.ledger.due(this.year);
    if (this.pending) return;
    if (this.year >= END_YEAR) {
      this.done = true;
      return;
    }
    this.tick++;
    if (this.tick % STEPS_PER_YEAR === 0) this.ledger.newYear();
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
    const before = this.ledger.agreement;
    this.ledger.choose(decision, option);
    this.pending = null;
    this.say(decision.options[option].result, option === 2 ? 'bad' : option === 0 ? 'good' : 'plain');
    if (decision.id === 'enforcement') this.patrolsSince = this.year;
    const now = this.ledger.agreement;
    if (now !== before) {
      // Support has changed for everyone out of work, so they decide again whether to retrain.
      for (const p of this.people) if (p.displaced) p.learnUntil = null;
      if (now === 'broken') this.say('The new agreement has collapsed. People say they won’t be fooled again.', 'bad');
    } else if (now === 'standing') this.once('kept', true, 'The new agreement still holds, and more people are willing to try again.', 'good');
    for (const id of BODIES) this.character(id).action = this.usualAction(id);
    this.civicAction = this.usualAction('civic');
  }

  /** What a main character does when they don't say otherwise. */
  private usualAction(id: CharacterId): CharacterAction | null {
    const allowed = this.allowedActions(id);
    const mind = opinionOf(id, this.ledger.made);
    const wish: Record<CharacterId, CharacterAction> = {
      asha: this.character('asha').displaced ? (mind === 'betrayed' ? 'protest' : 'retrain') : 'work',
      victor: 'run_business',
      rao: 'work',
      lin: 'work',
      kabir: mind === 'betrayed' ? 'protest' : 'investigate',
      civic: this.pick('control') === null || this.pick('control') === 0 ? 'advise' : 'run_services',
    };
    return allowed.includes(wish[id]) ? wish[id] : null;
  }

  /** What a main character is allowed to do right now. The AI may only pick from this list. */
  allowedActions(id: CharacterId): CharacterAction[] {
    const speakOut: CharacterAction[] = this.silenced ? [] : ['protest', 'give_speech'];
    switch (id) {
      case 'victor': return ['run_business', 'give_speech', 'meet_workers', 'stay_home'];
      case 'rao': return ['work', 'give_speech', 'meet_workers', 'visit_hospital', 'stay_home'];
      case 'lin': return ['work', 'help_neighbours', ...speakOut];
      case 'kabir': return ['investigate', 'stay_home', ...speakOut];
      case 'civic': return this.pick('control') === null || this.pick('control') === 0 ? ['advise', 'warn_people'] : ['run_services', 'warn_people'];
      default: {
        const asha = this.character('asha');
        const protest: CharacterAction[] = this.silenced ? [] : ['protest'];
        if (!asha.displaced) return ['work', ...protest];
        const options: CharacterAction[] = [...protest, 'help_neighbours', 'stay_home'];
        if (this.support === 0 || this.support === 1) options.unshift('retrain');
        return options;
      }
    }
  }

  /** Returns false, and changes nothing, if the action is not allowed. */
  setAction(id: CharacterId, action: CharacterAction): boolean {
    if (!this.allowedActions(id).includes(action)) return false;
    if (id === 'civic') this.civicAction = action;
    else this.character(id).action = action;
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
    return Array.from({ length: POPULATION }, (_, id) => {
      const character = BODIES[id];
      const job: Job = character
        ? ({ asha: 'factory', victor: 'owner', rao: 'mayor', lin: 'care', kabir: 'journalist' } as const)[character]
        : id < 49 ? 'factory' : id < 104 ? 'office' : id < 134 ? 'shop' : id < 164 ? 'care' : 'none';
      // 120 of 200 residents (60%) hold jobs that AI can affect.
      const exposed = job === 'factory' || (job === 'office' && id < 101) || (job === 'shop' && id < 127);
      const east = (job === 'office' || job === 'factory') && r() < 0.45;
      const home = HOMES[id === 1 ? 0 : east ? 8 + Math.floor(r() * 2) : Math.floor(r() * 8)]!;
      const angle = r() * Math.PI * 2;
      const radius = 6 + r() * 7;
      const friends = new Set<number>();
      while (friends.size < 4) {
        const f = Math.floor(r() * POPULATION);
        if (f !== id) friends.add(f);
      }
      const jitter = r() * 1.6 - 0.8;
      return {
        id, name: nameOf(id), home, job, exposed,
        ...(character ? { character } : {}),
        x: home.door[0] + jitter, z: home.door[1], px: home.door[0] + jitter, pz: home.door[1],
        heading: 0, moving: false, place: home, path: [], speed: 6 + r() * 2.2,
        tent: null, displaced: false, learnUntil: null,
        savings: id === 1 ? 100 : 40 + r() * 35, mood: 52 + r() * 16, trust: 44 + r() * 14, bias: id === 1 ? 35 : r() * 24 - 12,
        brave: id === 0 || id === 4 || r() < 0.3, friends: [...friends],
        activity: 'home' as Activity, protesting: false, lowMoodYears: 0, gone: false,
        offset: r() * 0.12, spot: squareSpot(22 + Math.cos(angle) * radius, 24 + Math.sin(angle) * radius),
        bench: parkSpot(-1.9 + r() * 2.9, 9.6 + r() * 5), shop: Math.floor(r() * SHOPS.length), scaredUntil: 0, action: null,
      };
    });
  }

  /** How far robots have spread, from 0 to 1. */
  private rollout(years: number) {
    return this.pick('ownership') === null ? 0 : Math.min(1, Math.max(0, (this.year - 1) / years));
  }

  private updateJobs() {
    if (this.ownership === null) return;
    const exposed = this.people.filter((p) => p.exposed);
    const extra = this.pick('asi') === 2 ? 0.08 * Math.min(1, (this.year - 10) / 2) : 0;
    const target = Math.floor(exposed.length * Math.min(1, AUTOMATION[this.ownership]! * this.rollout(JOB_YEARS) + extra));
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
      } else if (p.learnUntil === Infinity) {
        // Where there are courses, people who missed out get another try later.
        if (this.support !== 2 && this.rng() < 0.02) p.learnUntil = null;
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
      if (this.silenced || this.year < p.scaredUntil) p.protesting = false;
      else if (!p.protesting) p.protesting = p.job !== 'owner' && p.mood < 42 && p.trust < 45 && (p.brave || angryFriend);
      else if (p.mood > 48) p.protesting = false;
      else if (this.pick('enforcement') === 2 && !this.strike && this.rng() < 0.05) {
        // Robots that act alone break up protests.
        p.protesting = false;
        p.scaredUntil = this.year + 0.4 + this.rng() * 0.5;
      }

      if (p.savings <= 3 && p.displaced && p.tent === null) {
        const used = new Set(this.people.map((q) => q.tent));
        let slot = 0;
        while (used.has(slot)) slot++;
        if (slot < TENTS) p.tent = slot;
      } else if (p.tent !== null && (p.savings > 15 || !p.displaced)) {
        p.tent = null;
      }

      p.lowMoodYears = p.mood < 22 ? p.lowMoodYears + years : 0;
      // Main characters stay, so their stories can be followed to the end.
      if (p.lowMoodYears > 2 && this.rng() < 0.006 && !p.character && p.activity !== 'left') {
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
      place: FACTORY, path: [], speed: kind === 'enforcer' ? 4.4 : 6, wait: Math.floor(this.rng() * 60), carrying: false,
    });
  }

  private updateFleet() {
    if (this.ownership === null) return;
    const goal = FLEET[this.ownership]!;
    const enforcement = this.pick('enforcement');
    const patrols = enforcement === null ? 0 : Math.ceil(PATROLS[enforcement]! * Math.min(1, (this.year - this.patrolsSince) / 1.5 + 0.1));
    const want: Record<RobotKind, number> = {
      helper: Math.round(START_FLEET[0] + (goal[0]! - START_FLEET[0]) * this.rollout(FLEET_YEARS)),
      worker: Math.round(START_FLEET[1] + (goal[1]! - START_FLEET[1]) * this.rollout(FLEET_YEARS)),
      enforcer: patrols,
    };
    for (const kind of ['helper', 'worker', 'enforcer'] as const) {
      const have = this.robots.filter((r) => r.kind === kind);
      if (have.length < want[kind]) this.addRobot(kind);
      else if (have.length > want[kind]) this.robots.splice(this.robots.indexOf(have[have.length - 1]!), 1);
    }
  }

  private noteEvents() {
    const s = this.stats;
    const [trust, equality, freedom, safety, wellbeing] = this.scores;
    const lost = this.people.filter((p) => p.exposed && (p.job === 'none' || p.job === 'business')).length;
    const asi = this.pick('asi');
    this.once('first-loss', lost >= 1, 'Robots replace the first workers at the factory. Asha is one of them.', 'bad');
    this.once('forty-lost', lost >= 40, 'Forty residents have now lost their jobs to AI and robots.', 'bad');
    this.once('offices', s.officeWorkers <= 25, 'AI now does most office work. Whole floors stand empty.', 'bad');
    this.once('hundred-lost', lost >= 100, 'A hundred jobs are gone. The factory runs in the dark, because robots don’t need lights.', 'bad');
    this.once('protest', s.protesting >= 6, 'A protest starts in the square. People without work say nobody asked them.', 'bad');
    this.once('big-protest', s.protesting >= 45, 'The protest fills the square.', 'bad');
    this.once('tent', s.tents >= 1, 'The first family runs out of savings and moves into a tent by the square.', 'bad');
    this.once('tents', s.tents >= 25, 'Tents now cover the ground behind the square.', 'bad');
    this.once('new-work', s.newWork >= 6, 'Six people finish retraining and open small businesses.', 'good');
    this.once('new-work-2', s.newWork >= 40, 'Forty new small businesses now trade in the city.', 'good');
    this.once('left', s.left >= 1, 'The first residents pack up and leave the city.', 'bad');
    this.once('left-many', s.left >= 30, 'Thirty people have left. Some flats stand dark at night.', 'bad');
    this.once('helpers', this.robots.filter((r) => r.kind === 'helper').length >= 25, 'Twenty-five helper robots now assist older people, children and patients.', 'good');
    this.once('silence', this.silenced, 'The square is empty. People are afraid to speak in public.', 'bad');
    this.once('fires', safety < 35, 'Breakdowns and fires keep the sirens busy most nights.', 'bad');
    this.once('distrust', trust < 20, 'Almost nobody believes what the city says any more.', 'bad');
    this.once('gap', equality < 25, 'The walls around the rich streets have grown higher.', 'bad');
    this.once('clinic', wellbeing < 28, 'The hospital is so full that people wait outside.', 'bad');
    this.once('park', wellbeing > 68, 'The park is full every evening, and someone always brings music.', 'good');
    this.once('shared', equality > 75, 'The gap between the richest and poorest streets has almost closed.', 'good');
    this.once('voices', freedom > 72, 'A new open-air debate night starts in the square. Everyone gets a turn.', 'good');
    this.once('asi-wait', asi === 0 && this.year >= 11.3, 'The ASI is still being tested. Dr. Lin asks how many patients can wait.', 'plain');
    this.once('asi-stage', asi === 1 && this.year >= 11.3, 'Inspectors approve the ASI’s second stage. New medicines reach the hospital.', 'good');
    this.once('asi-out', asi === 2 && this.year >= 10.6, 'The ASI cures a disease on Monday, and cuts the power to three streets on Tuesday.', 'bad');
    this.once('strike', this.strike, 'A general strike begins. Workers, nurses and shopkeepers fill the square.', 'bad');
  }

  private chooseActivity(p: Person): Activity {
    if (p.activity === 'left') return 'left';
    const phase = (this.dayPhase + p.offset) % 1;
    if (this.strike && p.job !== 'owner' && p.job !== 'mayor' && p.id % 4 !== 0) return 'protest';
    if (phase > 0.84) return 'home';
    const evening = phase > 0.56;
    if (p.action && !evening) {
      const map: Partial<Record<CharacterAction, Activity>> = {
        work: 'work', retrain: 'learning', help_neighbours: 'helping', protest: this.silenced ? 'home' : 'protest', stay_home: 'home',
        run_business: 'work', give_speech: 'speech', meet_workers: 'square', visit_hospital: 'clinic', investigate: 'investigating',
      };
      return map[p.action] ?? 'home';
    }
    if (p.protesting) return 'protest';
    const [, , freedom, , wellbeing] = this.scores;
    // Poor health fills the hospital.
    if (!evening && p.job === 'none' && p.id % 9 < (50 - wellbeing) / 9) return 'clinic';
    if (evening) {
      if (this.silenced || (freedom < 32 && p.id % 2)) return 'home';
      if (p.savings > 35 && p.id % 3 === 0) return 'shopping';
      if (p.mood > 40) return p.id % 3 === 1 ? 'park' : 'square';
      return 'home';
    }
    if (p.job !== 'none') return 'work';
    if (p.displaced && p.learnUntil !== null && p.learnUntil !== Infinity) return 'learning';
    if (p.mood < 40) return 'home';
    return (['home', 'park', 'square'] as const)[p.id % 3]!;
  }

  private destination(p: Person, a: Activity): Place {
    const home = p.tent !== null ? tentSpot(p.tent) : p.home;
    switch (a) {
      case 'left': return EXIT;
      case 'home': return home;
      case 'work':
        switch (p.job) {
          case 'owner': return this.ownership === 2 ? TOWER : FACTORY;
          case 'factory': return FACTORY;
          case 'office': return OFFICES[p.id % OFFICES.length]!;
          case 'care': return HOSPITAL;
          case 'mayor': return HALL;
          default: return SHOPS[p.shop]!;
        }
      case 'shopping': return SHOPS[p.shop]!;
      case 'clinic': return HOSPITAL;
      case 'investigating': {
        const leads = [DATA_CENTRE, HALL, HOSPITAL, FACTORY];
        return leads[Math.floor(this.tick / STEPS_PER_DAY) % leads.length]!;
      }
      case 'learning':
      case 'helping': return HALL;
      case 'park': return p.bench;
      default: return p.spot;
    }
  }

  private updatePerson(p: Person) {
    if (this.tick % 5 === p.id % 5) {
      p.activity = this.chooseActivity(p);
      const goal = this.destination(p, p.activity);
      if (goal.id !== p.place.id || goal.door[0] !== p.place.door[0]) this.send(p, goal);
    }
    // Unhappy people drag their feet.
    this.move(p, p.mood < 30 ? 0.75 : 1);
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
      goal = r.carrying ? pick([...SHOPS, ...OFFICES, HOSPITAL, DATA_CENTRE]) : FACTORY;
    } else if (r.kind === 'helper') {
      goal = this.ownership === 2 ? pick([TOWER, FACTORY]) : pick([HALL, HOSPITAL, HOSPITAL, parkSpot(this.rng() * 2.4 - 1.5, 10.5), squareSpot(16 + this.rng() * 12, 18 + this.rng() * 12), ...HOMES]);
    } else {
      // Guides stand at crossings. Robots that act alone also ring the square.
      const roadside = post(pick([-57, -30, -8, 8, 30, 58, 84]) + this.rng() * 3, this.rng() < 0.5 ? 1 : -1);
      goal = this.pick('enforcement') === 2 && this.rng() < 0.5 ? squareSpot(12 + this.rng() * 22, 11.5 + this.rng() * 4) : roadside;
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

  private move(m: Mover, pace = 1) {
    m.px = m.x;
    m.pz = m.z;
    let left = m.speed * STEP_SPEED * pace;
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
