import { DECISIONS, SCORE_NAMES, type Choice, type Decision, type DecisionId, type OptionIndex, type Scores } from '../sim/decisions.ts';
import { CAST, memoriesOf, opinionOf, type CharacterId } from '../sim/cast.ts';
import { END_YEAR, type Person, type Robot, type Sim } from '../sim/sim.ts';
import { CHARACTERS, fate } from '../characters/script.ts';
import type { Stop } from './tour.ts';

type Attrs = Record<string, string | boolean | ((e: Event) => void)>;

/** Small element builder. Text always goes in as text, never as markup. */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === 'function') node.addEventListener(k, v);
    else if (v === true) node.setAttribute(k, '');
    else if (v !== false) node.setAttribute(k, v);
  }
  node.append(...kids);
  return node;
}

const scoreColor = (n: number) => (n < 40 ? '#c0392b' : n < 55 ? '#d18a1f' : '#1a8c7a');
export type Speed = 0 | 1 | 4;

export interface Handlers {
  start(): void;
  choose(option: OptionIndex): void;
  speed(s: Speed): void;
  /** Go back to the decision with this position in the run. */
  rewind(index: number): void;
  meet(id: CharacterId): void;
  sound(): boolean;
  nextStop(): void;
  skipTour(): void;
  follow(): void;
  closeCard(): void;
  home(): void;
}

export interface FinishedRun { made: readonly Choice[]; scores: Scores; outcome: string }

export const OUTCOME = {
  utopia: { title: 'Meridian became a utopia', short: 'Utopia', text: 'People, robots and AI live well together, and the people still have a say.' },
  middle: { title: 'Meridian lives in an uneasy middle', short: 'Uneasy middle', text: 'Some things work and some don’t. The story could still go either way.' },
  dystopia: { title: 'Meridian became a dystopia', short: 'Dystopia', text: 'The machines did what they were told, for too few people, and nobody was left who could stop them.' },
} as const;

const JOBS: Record<Person['job'], string> = {
  factory: 'Factory worker', shop: 'Shop worker', care: 'Hospital worker', owner: 'Owner of Hale Robotics', office: 'Office worker', mayor: 'Mayor of Meridian', journalist: 'Journalist',
  business: 'Runs a small business', none: 'No paid job',
};

export class UI {
  private readonly root = document.querySelector<HTMLElement>('#ui')!;
  private readonly tagRoot = document.querySelector<HTMLElement>('#tags')!;
  private readonly yearText = el('p', { id: 'year', class: 'sign' }, 'Year 0');
  private readonly fill = el('i');
  private readonly marks: { id: DecisionId; node: HTMLElement }[];
  private readonly head: HTMLElement;
  private readonly scores: HTMLElement;
  private readonly scoreRows: { bar: HTMLElement; out: HTMLOutputElement }[] = [];
  private readonly tools: HTMLElement;
  private readonly speedButtons = new Map<Speed, HTMLButtonElement>();
  private readonly soundButton = el('button', { type: 'button', 'aria-pressed': 'false', click: () => this.soundButton.setAttribute('aria-pressed', String(this.on.sound())) }, 'Sound');
  private readonly feed: HTMLElement;
  private readonly feedList = el('ol', { 'aria-live': 'polite' });
  private readonly who = el('section', { id: 'who', class: 'panel', hidden: true, 'aria-label': 'Selected resident' });
  private sheet: HTMLElement | null = null;
  private readonly tags = {} as Record<CharacterId, HTMLElement>;
  private readonly bubbles = {} as Record<CharacterId, { node: HTMLElement; until: number }>;
  private readonly on: Handlers;
  /** Tags and speech bubbles already placed this frame, so the next one can move out of the way. */
  private placed: { x: number; y: number; w: number; h: number }[] = [];
  private feedKey = '';

  constructor(on: Handlers) {
    this.on = on;
    this.marks = DECISIONS.map((d) => ({ id: d.id, node: el('b', { style: `left:${(d.year / END_YEAR) * 100}%`, title: `Year ${d.year}: ${d.question}` }) }));
    this.head = el('header', { id: 'head', class: 'panel' }, el('h1', {}, 'AI World: Meridian'), this.yearText, el('div', { id: 'track' }, this.fill, ...this.marks.map((m) => m.node)));
    this.scores = el('section', { id: 'scores', class: 'panel', 'aria-label': 'City scores' }, ...SCORE_NAMES.map((name) => {
      const bar = el('i');
      const out = el('output');
      this.scoreRows.push({ bar, out });
      return el('div', {}, name, el('span', { class: 'bar' }, bar), out);
    }));
    const speed = (s: Speed, label: string, name: string) => {
      const b = el('button', { type: 'button', 'aria-label': name, title: name, click: () => on.speed(s) }, label);
      this.speedButtons.set(s, b);
      return b;
    };
    this.tools = el('nav', { id: 'tools', class: 'panel', 'aria-label': 'Time and camera' },
      speed(0, 'Pause', 'Pause time'), speed(1, 'Play', 'Normal speed'), speed(4, 'Fast', 'Four times faster'),
      el('button', { type: 'button', title: 'See the whole district', click: () => on.home() }, 'Whole city'),
      this.soundButton);
    this.feed = el('section', { id: 'feed', class: 'panel' }, el('h2', {}, 'What’s happening'), this.feedList);
    this.root.append(this.head, this.scores, this.tools, this.feed, this.who);
    for (const id of CAST) {
      this.tags[id] = el('button', { type: 'button', class: 'tag', style: `--c:${CHARACTERS[id].color}`, title: `Follow ${CHARACTERS[id].name}`, click: () => on.meet(id) }, CHARACTERS[id].short);
      this.bubbles[id] = { node: el('div', { class: 'bubble', hidden: true, style: `--c:${CHARACTERS[id].color}` }), until: 0 };
      this.tagRoot.append(this.tags[id], this.bubbles[id].node);
    }
    this.showGame(false);
  }

  private live = false;

  private showGame(on: boolean) {
    this.live = on;
    for (const n of [this.head, this.scores, this.tools, this.feed]) n.hidden = !on;
    this.tagRoot.hidden = !on;
  }

  intro() {
    this.openSheet(el('section', { id: 'intro', class: 'panel' },
      el('h1', {}, 'AGI has just arrived in Meridian'),
      el('p', {}, 'Two hundred people and ten robots share this city. Over the next 20 years you’ll make eight big decisions, and the city will change with each one.'),
      el('p', {}, 'Click anyone, or a name tag, to follow their life. Drag to look around, and scroll or pinch to zoom. A full run takes about 20 minutes, or five on Fast.'),
      el('button', { type: 'button', class: 'primary', id: 'start', click: () => this.on.start() }, 'Start in year 0')), false);
  }

  begin() {
    this.closeSheet();
    this.showGame(true);
  }

  private openSheet(node: HTMLElement, hidePanels: boolean) {
    this.closeSheet();
    this.guide.hidden = true;
    this.sheet = node;
    this.root.append(node);
    if (hidePanels) this.scores.hidden = this.feed.hidden = true;
    // Focus the sheet itself, so no option looks preselected.
    node.tabIndex = -1;
    node.focus({ preventScroll: true });
  }

  closeSheet() {
    this.sheet?.remove();
    this.sheet = null;
    for (const n of [this.head, this.tools, this.scores, this.feed]) n.hidden = !this.live;
  }

  decision(d: Decision, lastPick: OptionIndex | null): (id: CharacterId, text: string) => void {
    const voices = {} as Record<CharacterId, HTMLElement>;
    const voice = (id: CharacterId) => {
      voices[id] = el('span', {}, 'is thinking…');
      return el('p', { style: `--c:${CHARACTERS[id].color}` }, el('b', {}, CHARACTERS[id].short), voices[id]);
    };
    this.card(null);
    this.openSheet(el('section', { id: 'sheet', class: 'panel', role: 'dialog', 'aria-labelledby': 'question' },
      el('header', {},
        el('div', {}, el('h2', { id: 'question' }, d.question), el('p', {}, d.context)),
        el('p', { class: 'when' }, `Year ${d.year}`)),
      el('div', { class: 'voices' }, ...CAST.map(voice)),
      el('div', { class: 'options' }, ...d.options.map((o, i) => el('button', {
        type: 'button', 'data-option': String(i), 'data-picked': lastPick === i, click: () => this.on.choose(i as OptionIndex),
      }, el('h3', {}, o.title), el('span', {}, o.promise), el('span', { class: 'cost' }, o.cost))))), true);
    return (id, text) => { voices[id].textContent = text; };
  }

  private readonly guide = el('section', { id: 'guide', class: 'panel', hidden: true, 'aria-live': 'polite' });

  /** One stop of the closing tour. */
  tour(stop: Stop, at: number, of: number) {
    this.card(null);
    if (!this.guide.isConnected) this.root.append(this.guide);
    this.guide.hidden = false;
    this.scores.hidden = this.feed.hidden = true;
    this.guide.replaceChildren(
      el('p', { class: 'when' }, `Year ${END_YEAR}, stop ${at + 1} of ${of}`), el('h2', {}, stop.title), el('p', {}, stop.text),
      el('div', { class: 'row' },
        el('button', { type: 'button', class: 'primary', id: 'next-stop', click: () => this.on.nextStop() }, at + 1 < of ? 'Next' : 'See the ending'),
        ...(at + 1 < of ? [el('button', { type: 'button', class: 'quiet', id: 'skip-tour', click: () => this.on.skipTour() }, 'Skip the tour')] : [])));
  }

  hideTour() {
    this.guide.hidden = true;
    this.scores.hidden = this.feed.hidden = !this.live;
  }

  end(sim: Sim, runs: readonly FinishedRun[]) {
    this.card(null);
    const s = sim.stats;
    const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
    const facts = [
      `${count(s.newWork, 'person has', 'people have')} built a new working life after losing a job.`,
      s.displaced ? `${count(s.displaced, 'person is', 'people are')} still without work.` : 'Nobody who lost a job is still without work.',
      s.tents ? `${count(s.tents, 'person lives', 'people live')} in a tent by the square.` : 'Nobody lives in a tent.',
      s.left ? `${count(s.left, 'person has', 'people have')} left the city.` : 'Everyone has stayed in the city.',
    ];
    const weight = (c: Choice) => c.decision.options[c.option].effects.reduce((a, b) => a + Math.abs(b), 0);
    const why = [...sim.ledger.made].sort((a, b) => weight(b) - weight(a)).slice(0, 4).map((c) => {
      const moved = c.decision.options[c.option].effects.map((n, k) => ({ n, name: SCORE_NAMES[k]!.toLowerCase() })).filter((e) => Math.abs(e.n) >= 4).sort((a, b) => Math.abs(b.n) - Math.abs(a.n)).slice(0, 3);
      const list = moved.map((e) => `${e.name} ${e.n > 0 ? 'rose' : 'fell'} by ${Math.abs(e.n)}`).join(', ');
      return el('li', {}, el('b', {}, `Year ${c.decision.year}, ${c.decision.options[c.option].title}`), list ? `: ${list}.` : ': the scores barely moved.');
    });
    const outcome = OUTCOME[sim.direction];
    this.openSheet(el('section', { id: 'sheet', class: 'panel', role: 'dialog', 'aria-labelledby': 'outcome' },
      el('div', { id: 'end' },
        el('h2', { id: 'outcome' }, outcome.title), el('p', {}, outcome.text),
        el('div', { class: 'cols' },
          el('div', {}, el('h3', {}, 'What changed since year 0'), ...sim.scores.map((n, i) => {
            const d = Math.round(n - 50);
            const width = Math.min(50, Math.abs(d));
            return el('div', { class: 'delta' }, SCORE_NAMES[i]!, el('div', { class: 'bar' }, el('i', { style: `width:${width}%;left:${d < 0 ? 50 - width : 50}%;background:${scoreColor(n)}` })), el('span', {}, `${Math.round(n)} (${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d)})`));
          }), ...facts.map((f) => el('p', {}, f))),
          el('div', {}, el('h3', {}, 'What mattered most'), el('ul', {}, ...why)),
          el('div', {}, el('h3', {}, 'What became of them'), ...CAST.map((id) => el('p', {}, el('b', { style: `color:${CHARACTERS[id].color}` }, `${CHARACTERS[id].short}. `), fate(id, sim))))),
        el('h3', { class: 'gap' }, 'Go back and change one decision'),
        el('ol', { class: 'back' }, ...sim.ledger.made.map((c, i) => el('li', {}, el('button', { type: 'button', class: 'quiet', 'data-rewind': String(i), click: () => this.on.rewind(i) },
          el('b', {}, `Year ${c.decision.year}: ${c.decision.question}`), el('span', {}, c.decision.options[c.option].title))))),
        runs.length > 1 ? this.compare(runs.slice(0, 3)) : '',
        el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', click: () => { this.closeSheet(); } }, 'Look around the city')),
        el('p', { class: 'fine' }, 'This is a story, not a forecast. The pressure on jobs is based on published research. The city, the scores, the characters and the timing are invented.'))), true);
    this.head.hidden = this.tools.hidden = true;
  }

  /** Finished runs side by side. Rows where they differ stand out. */
  private compare(runs: readonly FinishedRun[]) {
    const ids = [...new Map(runs.flatMap((r) => r.made.map((c) => [c.decision.id, c.decision] as const))).values()].sort((a, b) => a.year - b.year);
    const title = (r: FinishedRun, id: DecisionId) => {
      const c = r.made.find((m) => m.decision.id === id);
      return c ? c.decision.options[c.option].title : 'Didn’t come up';
    };
    return el('div', { class: 'runs' }, el('h3', { class: 'gap' }, 'Your cities compared'), el('table', {},
      el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Decision'), ...runs.map((r, i) => el('th', { scope: 'col' }, `${i === 0 ? 'This city' : i === 1 ? 'The one before' : 'Earlier'}: ${r.outcome}`)))),
      el('tbody', {},
        ...ids.map((d) => {
          const cells = runs.map((r) => title(r, d.id));
          return el('tr', { class: new Set(cells).size > 1 ? 'differs' : '' }, el('th', { scope: 'row' }, d.question), ...cells.map((c) => el('td', {}, c)));
        }),
        ...SCORE_NAMES.map((name, i) => el('tr', {}, el('th', { scope: 'row' }, name), ...runs.map((r) => el('td', {}, String(Math.round(r.scores[i]!)))))))));
  }

  // ---------- live updates ----------

  update(sim: Sim, speed: Speed) {
    this.yearText.textContent = `Year ${Math.min(END_YEAR, Math.floor(sim.year))}`;
    this.fill.style.width = `${(sim.year / END_YEAR) * 100}%`;
    this.marks.forEach((m) => m.node.classList.toggle('past', sim.pick(m.id) !== null));
    sim.scores.forEach((n, i) => {
      const row = this.scoreRows[i]!;
      row.bar.style.width = `${n}%`;
      row.bar.style.background = scoreColor(n);
      row.out.textContent = String(Math.round(n));
    });
    for (const [s, b] of this.speedButtons) b.setAttribute('aria-pressed', String(s === speed));
    const key = `${sim.events.length}:${sim.events.at(-1)?.text}`;
    if (key !== this.feedKey) {
      this.feedKey = key;
      this.feedList.replaceChildren(...sim.events.slice(-4).reverse().map((e) => el('li', { class: e.tone }, el('b', {}, `Year ${Math.floor(e.year)}`), e.text)));
    }
  }

  card(subject: { person: Person; sim: Sim } | { robot: Robot; sim: Sim } | { civic: true; sim: Sim } | null, following = false) {
    this.who.hidden = !subject;
    this.root.classList.toggle('reading', Boolean(subject));
    if (!subject) { this.who.replaceChildren(); this.cardKey = ''; return; }
    const info = 'person' in subject ? describePerson(subject.person, subject.sim) : 'robot' in subject ? describeRobot(subject.robot, subject.sim) : describeCivic(subject.sim);
    const key = JSON.stringify([info, following]);
    if (key === this.cardKey) return;
    this.cardKey = key;
    const hadFocus = this.who.contains(document.activeElement) ? document.activeElement?.className : null;
    this.who.replaceChildren(
      el('button', { type: 'button', class: 'close', 'aria-label': 'Close', click: () => this.on.closeCard() }, '×'),
      el('h2', {}, info.name), el('p', {}, info.now),
      el('dl', {}, ...info.rows.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)])),
      ...('civic' in subject ? [] : [el('button', { type: 'button', class: 'quiet', style: 'margin-top:12px', click: () => this.on.follow() }, following ? 'Stop following' : 'Follow')]));
    if (hadFocus) this.who.querySelector<HTMLElement>(`button.${hadFocus}`)?.focus();
  }
  private cardKey = '';

  say(id: CharacterId, text: string) {
    const b = this.bubbles[id];
    b.node.replaceChildren(el('b', {}, `${CHARACTERS[id].short} `), text);
    b.until = performance.now() + 9000;
  }

  hush() {
    for (const b of Object.values(this.bubbles)) b.until = 0;
  }

  /** Put a box where it doesn't cover one that is already there. Moves down, a step at a time. */
  private settle(x: number, y: number, w: number, h: number) {
    for (let tries = 0; tries < 8; tries++) {
      const hit = this.placed.find((o) => x < o.x + o.w + 4 && x + w + 4 > o.x && y < o.y + o.h + 4 && y + h + 4 > o.y);
      if (!hit) break;
      y = hit.y + hit.h + 5;
    }
    this.placed.push({ x, y, w, h });
    return y;
  }

  /** Bubbles first, then name tags, so speech gets the best place. */
  placeTags(at: Record<CharacterId, { x: number; y: number } | null>) {
    this.placed = [];
    const wide = innerWidth > 760;
    const now = performance.now();
    const talking = (id: CharacterId) => this.bubbles[id].until > now && !this.sheet;
    let spare = 150;
    for (const id of CAST) {
      const { node } = this.bubbles[id];
      node.hidden = !talking(id);
      if (node.hidden) continue;
      const [w, h, p] = [node.offsetWidth, node.offsetHeight, at[id]];
      const left = wide ? 292 : 10;
      const x = Math.max(left, Math.min(innerWidth - w - (wide ? 328 : 10), p ? p.x - w / 2 : left));
      const y = this.settle(x, Math.max(140, Math.min(innerHeight - h - 90, p ? p.y - h - 14 : spare)), w, h);
      if (!p) spare += h + 8;
      node.style.transform = `translate(${x}px, ${y}px)`;
    }
    for (const id of CAST) {
      const tag = this.tags[id];
      const p = at[id];
      tag.hidden = !p || talking(id) || Boolean(this.sheet);
      if (tag.hidden || !p) continue;
      const [w, h] = [tag.offsetWidth, tag.offsetHeight];
      tag.style.transform = `translate(${p.x - w / 2}px, ${this.settle(p.x - w / 2, p.y - h * 1.3, w, h)}px)`;
    }
  }
}

const MINDS = { hopeful: 'Feels heard', unsure: 'Isn’t sure', betrayed: 'Feels betrayed' } as const;

/** What a main character thinks of the city, and the decision they remember best. */
function inner(id: CharacterId, sim: Sim): [string, string][] {
  const { made } = sim.ledger;
  const strongest = memoriesOf(id, made, 1)[0];
  return strongest ? [['The city', MINDS[opinionOf(id, made)]], ['Remembers', `Year ${strongest.decision.year}: ${strongest.decision.options[strongest.option].title}`]] : [];
}

function describeCivic(sim: Sim) {
  const power = sim.pick('control');
  const now = {
    advise: 'Sending its advice to city hall.', run_services: 'Running power, transport and health.', warn_people: 'Trying to warn people about something.',
  }[sim.civicAction as string] ?? 'Learning how the city works.';
  return { name: 'CIVIC, the city’s AI', now, rows: [['Power', power === null ? 'Not decided yet' : ['Advice only', 'Runs services, can be overruled', 'Total'][power]!], ...inner('civic', sim)] as [string, string][] };
}

function describePerson(p: Person, sim: Sim) {
  const mood = p.mood < 25 ? 'Desperate' : p.mood < 42 ? 'Unhappy' : p.mood < 58 ? 'Getting by' : p.mood < 74 ? 'Content' : 'Thriving';
  const trust = p.trust < 32 ? 'Very little' : p.trust < 46 ? 'Wary' : p.trust < 58 ? 'Some' : 'Strong';
  const money = p.savings < 5 ? 'Nothing left' : p.savings < 25 ? 'Nearly gone' : p.savings < 60 ? 'Enough for now' : 'Comfortable';
  const now: Record<Person['activity'], string> = {
    home: p.tent !== null ? 'Resting in a tent by the square.' : 'Heading home.',
    work: 'Going to work.',
    shopping: 'Out at the shops.',
    square: 'Meeting friends in the square.',
    park: 'Spending time in the park.',
    clinic: p.character ? 'Visiting patients at the hospital.' : 'Going to see a doctor.',
    investigating: 'Following a story across the city.',
    learning: 'Learning new skills at city hall.',
    helping: 'Helping neighbours at city hall.',
    protest: sim.strike ? 'On strike, with half the city.' : sim.support === 2 ? 'Protesting, because the city cut people off.' : 'Protesting for people who lost their jobs.',
    speech: 'Giving a speech in the square.',
    left: 'Leaving the city for good.',
  };
  const job = p.displaced ? 'Lost to a robot' : p.exposed && p.job !== 'business' ? `${JOBS[p.job]}, at risk` : JOBS[p.job];
  return { name: p.name, now: now[p.activity], rows: [['Work', job], ['Mood', mood], ['Savings', money], ['Trust in AI', trust], ...(p.character ? inner(p.character, sim) : [])] as [string, string][] };
}

function describeRobot(r: Robot, sim: Sim) {
  const owner = sim.ownership === null ? 'The factory' : ['Every resident', 'A local company', 'Hale Robotics'][sim.ownership]!;
  const about = {
    helper: ['Helper robot', sim.ownership === 2 ? 'Serving the tower and the factory.' : 'Helping residents around the city.'],
    worker: ['Worker robot', r.carrying ? 'Delivering goods to the shops.' : 'Returning to the factory for more goods.'],
    enforcer: sim.pick('enforcement') === 2 ? ['Enforcement robot', 'Patrolling. It may use force without asking anyone.']
      : sim.pick('enforcement') === 1 ? ['Enforcement robot', 'Watching for trouble. A human must approve any force.'] : ['Street guide', 'Guiding traffic and helping people find their way.'],
  }[r.kind];
  return { name: about[0]!, now: about[1]!, rows: [['Owned by', owner]] as [string, string][] };
}
