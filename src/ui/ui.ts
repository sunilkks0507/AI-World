import { DECISIONS, SCORE_NAMES, type Decision, type OptionIndex, type Scores } from '../sim/decisions.ts';
import { END_YEAR, type CharacterId, type Person, type Robot, type Sim } from '../sim/sim.ts';
import { CHARACTERS, fate } from '../characters/script.ts';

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
export type Speed = 0 | 1 | 3;

export interface Handlers {
  start(): void;
  choose(option: OptionIndex): void;
  speed(s: Speed): void;
  rewind(decision: 0 | 1): void;
  follow(): void;
  closeCard(): void;
  home(): void;
}

export interface FinishedRun { choices: OptionIndex[]; scores: Scores; outcome: string }

export const OUTCOME = {
  utopia: { title: 'Meridian is heading towards utopia', short: 'Towards utopia' },
  middle: { title: 'Meridian is stuck in an uneasy middle', short: 'Uneasy middle' },
  dystopia: { title: 'Meridian is heading towards dystopia', short: 'Towards dystopia' },
} as const;

const JOBS: Record<Person['job'], string> = {
  factory: 'Factory worker', shop: 'Shop worker', care: 'Community worker', owner: 'Owner of Hale Robotics',
  business: 'Runs a small business', none: 'No paid job',
};

export class UI {
  private readonly root = document.querySelector<HTMLElement>('#ui')!;
  private readonly tagRoot = document.querySelector<HTMLElement>('#tags')!;
  private readonly yearText = el('p', { id: 'year', class: 'sign' }, 'Year 0');
  private readonly fill = el('i');
  private readonly marks: HTMLElement[];
  private readonly head: HTMLElement;
  private readonly scores: HTMLElement;
  private readonly scoreRows: { bar: HTMLElement; out: HTMLOutputElement }[] = [];
  private readonly tools: HTMLElement;
  private readonly speedButtons = new Map<Speed, HTMLButtonElement>();
  private readonly feed: HTMLElement;
  private readonly feedList = el('ol', { 'aria-live': 'polite' });
  private readonly who = el('section', { id: 'who', class: 'panel', hidden: true, 'aria-label': 'Selected resident' });
  private sheet: HTMLElement | null = null;
  private readonly tags = {} as Record<CharacterId, HTMLElement>;
  private readonly bubbles = {} as Record<CharacterId, { node: HTMLElement; until: number }>;
  private readonly on: Handlers;
  private ashaBox: { x: number; y: number; w: number; h: number } | null = null;
  private feedKey = '';

  constructor(on: Handlers) {
    this.on = on;
    this.marks = DECISIONS.map((d) => el('b', { style: `left:${(d.year / END_YEAR) * 100}%`, title: d.question }));
    this.head = el('header', { id: 'head', class: 'panel' }, el('h1', {}, 'AI World: Meridian'), this.yearText, el('div', { id: 'track' }, this.fill, ...this.marks));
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
      speed(0, 'Pause', 'Pause time'), speed(1, 'Play', 'Normal speed'), speed(3, 'Fast', 'Triple speed'),
      el('button', { type: 'button', title: 'See the whole district', click: () => on.home() }, 'Whole city'));
    this.feed = el('section', { id: 'feed', class: 'panel' }, el('h2', {}, 'What’s happening'), this.feedList);
    this.root.append(this.head, this.scores, this.tools, this.feed, this.who);
    for (const id of ['asha', 'victor'] as const) {
      this.tags[id] = el('div', { class: 'tag', style: `--c:${CHARACTERS[id].color}` }, CHARACTERS[id].name.split(' ')[0]!);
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
      el('p', {}, 'Fifty people and ten robots share this district. Over the next six years you’ll make two big decisions, and the city will change with each one.'),
      el('p', {}, 'Click anyone to see how their life is going. Drag to look around, and scroll or pinch to zoom.'),
      el('button', { type: 'button', class: 'primary', id: 'start', click: () => this.on.start() }, 'Start in year 0')), false);
  }

  begin() {
    this.closeSheet();
    this.showGame(true);
  }

  private openSheet(node: HTMLElement, hidePanels: boolean) {
    this.closeSheet();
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
    this.scores.hidden = this.feed.hidden = !this.live;
  }

  decision(d: Decision, lastPick: OptionIndex | null): (id: CharacterId, text: string) => void {
    const voices = {} as Record<CharacterId, HTMLElement>;
    const voice = (id: CharacterId) => {
      voices[id] = el('span', {}, 'is thinking…');
      return el('p', { style: `--c:${CHARACTERS[id].color}` }, el('b', {}, CHARACTERS[id].name), voices[id]);
    };
    this.card(null);
    this.openSheet(el('section', { id: 'sheet', class: 'panel', role: 'dialog', 'aria-labelledby': 'question' },
      el('header', {},
        el('div', {}, el('h2', { id: 'question' }, d.question), el('p', {}, d.context)),
        el('div', { class: 'voices' }, voice('asha'), voice('victor'))),
      el('div', { class: 'options' }, ...d.options.map((o, i) => el('button', {
        type: 'button', 'data-option': String(i), 'data-picked': lastPick === i, click: () => this.on.choose(i as OptionIndex),
      }, el('h3', {}, o.title), el('span', {}, o.promise), el('span', { class: 'cost' }, o.cost))))), true);
    return (id, text) => { voices[id].textContent = text; };
  }

  end(sim: Sim, runs: readonly FinishedRun[]) {
    this.card(null);
    const s = sim.stats;
    const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
    const facts = [
      `${count(s.newWork, 'person has', 'people have')} built a new working life after losing a job.`,
      `${count(s.displaced, 'person is', 'people are')} still without work.`,
      s.tents ? `${count(s.tents, 'person lives', 'people live')} in a tent by the square.` : 'Nobody has lost their home.',
      s.left ? `${count(s.left, 'person has', 'people have')} left the city.` : 'Everyone has stayed in the city.',
    ];
    const why = sim.choices.map((c, i) => {
      const d = DECISIONS[i]!;
      const moved = d.options[c].effects.map((n, k) => ({ n, name: SCORE_NAMES[k]!.toLowerCase() })).filter((e) => Math.abs(e.n) >= 4).sort((a, b) => Math.abs(b.n) - Math.abs(a.n)).slice(0, 3);
      const list = moved.map((e) => `${e.name} ${e.n > 0 ? 'rose' : 'fell'} by ${Math.abs(e.n)}`).join(', ');
      return el('li', {}, el('b', {}, d.options[c].title), list ? `: ${list}.` : ': the scores barely moved.');
    });
    const table = runs.length > 1 ? el('div', { class: 'runs' }, el('table', {},
      el('thead', {}, el('tr', {}, ...['Your runs', ...DECISIONS.map((d) => d.question)].map((h) => el('th', { scope: 'col' }, h)))),
      el('tbody', {}, ...runs.map((r) => el('tr', {}, el('td', {}, el('b', {}, r.outcome)), ...r.choices.map((c, i) => el('td', {}, DECISIONS[i]!.options[c].title))))))) : '';
    this.openSheet(el('section', { id: 'sheet', class: 'panel', role: 'dialog', 'aria-labelledby': 'outcome' },
      el('div', { id: 'end' },
        el('h2', { id: 'outcome' }, OUTCOME[sim.direction].title),
        el('div', { class: 'cols' },
          el('div', {}, el('h3', {}, 'What changed since year 0'), ...sim.scores.map((n, i) => {
            const d = Math.round(n - 50);
            const width = Math.min(50, Math.abs(d));
            return el('div', { class: 'delta' }, SCORE_NAMES[i]!, el('div', { class: 'bar' }, el('i', { style: `width:${width}%;left:${d < 0 ? 50 - width : 50}%;background:${scoreColor(n)}` })), el('span', {}, `${Math.round(n)} (${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d)})`));
          })),
          el('div', {}, el('h3', {}, 'Because you chose'), el('ul', {}, ...why), ...facts.map((f) => el('p', {}, f))),
          el('div', {}, el('h3', {}, 'What became of them'), el('p', {}, fate('asha', sim)), el('p', {}, fate('victor', sim)))),
        el('div', { class: 'row' },
          el('button', { type: 'button', class: 'primary', click: () => this.on.rewind(1) }, 'Change the jobs decision'),
          el('button', { type: 'button', class: 'quiet', click: () => this.on.rewind(0) }, 'Change who owns the robots'),
          el('button', { type: 'button', class: 'quiet', click: () => { this.closeSheet(); } }, 'Look around the city')),
        table,
        el('p', { class: 'fine' }, 'This is a story, not a forecast. The pressure on jobs is based on published research. The city, the scores and the characters are invented.'))), true);
  }

  // ---------- live updates ----------

  update(sim: Sim, speed: Speed) {
    this.yearText.textContent = `Year ${Math.min(END_YEAR, Math.floor(sim.year))}`;
    this.fill.style.width = `${(sim.year / END_YEAR) * 100}%`;
    this.marks.forEach((m, i) => m.classList.toggle('past', sim.choices.length > i));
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

  card(subject: { person: Person; sim: Sim } | { robot: Robot; sim: Sim } | null, following = false) {
    this.who.hidden = !subject;
    if (!subject) { this.who.replaceChildren(); this.cardKey = ''; return; }
    const info = 'person' in subject ? describePerson(subject.person, subject.sim) : describeRobot(subject.robot, subject.sim);
    const key = JSON.stringify([info, following]);
    if (key === this.cardKey) return;
    this.cardKey = key;
    const hadFocus = this.who.contains(document.activeElement) ? document.activeElement?.className : null;
    this.who.replaceChildren(
      el('button', { type: 'button', class: 'close', 'aria-label': 'Close', click: () => this.on.closeCard() }, '×'),
      el('h2', {}, info.name), el('p', {}, info.now),
      el('dl', {}, ...info.rows.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)])),
      el('button', { type: 'button', class: 'quiet', style: 'margin-top:12px', click: () => this.on.follow() }, following ? 'Stop following' : 'Follow'));
    if (hadFocus) this.who.querySelector<HTMLElement>(`button.${hadFocus}`)?.focus();
  }
  private cardKey = '';

  say(id: CharacterId, text: string) {
    const b = this.bubbles[id];
    b.node.replaceChildren(el('b', {}, `${CHARACTERS[id].name.split(' ')[0]} `), text);
    b.until = performance.now() + 9000;
  }

  hush() {
    for (const b of Object.values(this.bubbles)) b.until = 0;
  }

  placeTag(id: CharacterId, at: { x: number; y: number } | null) {
    const tag = this.tags[id];
    const bubble = this.bubbles[id];
    const talking = bubble.until > performance.now() && !this.sheet;
    tag.hidden = !at || talking;
    bubble.node.hidden = !talking;
    if (at) tag.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -130%)`;
    if (id === 'asha' && !talking) this.ashaBox = null;
    if (talking) {
      const w = bubble.node.offsetWidth;
      const h = bubble.node.offsetHeight;
      const pad = innerWidth > 760 ? 292 : 10;
      const spare = id === 'asha' ? pad : innerWidth - pad - w - (innerWidth > 760 ? 24 : 0);
      const x = Math.max(pad, Math.min(innerWidth - w - (innerWidth > 760 ? 328 : 10), at ? at.x - w / 2 : spare));
      const y = Math.max(140, Math.min(innerHeight - h - 90, at ? at.y - h - 14 : id === 'asha' ? 150 : 270));
      // Asha is placed first; Victor's bubble moves below hers if they would overlap.
      const other = this.ashaBox;
      const top = id === 'victor' && other && x < other.x + other.w + 8 && x + w + 8 > other.x && y < other.y + other.h + 8 && y + h + 8 > other.y ? other.y + other.h + 8 : y;
      if (id === 'asha') this.ashaBox = { x, y, w, h };
      bubble.node.style.transform = `translate(${x}px, ${top}px)`;
    }
  }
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
    learning: 'Learning new skills at the community hall.',
    helping: 'Helping neighbours at the community hall.',
    protest: sim.support === 2 ? 'Protesting, because the city cut people off.' : 'Protesting for people who lost their jobs.',
    speech: 'Giving a speech in the square.',
    left: 'Leaving the city for good.',
  };
  const job = p.displaced ? 'Lost to a robot' : p.exposed && p.job !== 'business' ? `${JOBS[p.job]}, at risk` : JOBS[p.job];
  return { name: p.character === 'victor' ? 'Victor Hale' : p.name, now: now[p.activity], rows: [['Work', job], ['Mood', mood], ['Savings', money], ['Trust in AI', trust]] as [string, string][] };
}

function describeRobot(r: Robot, sim: Sim) {
  const owner = sim.ownership === null ? 'The factory' : ['Every resident', 'A local company', 'Hale Robotics'][sim.ownership]!;
  const about = {
    helper: ['Helper robot', sim.ownership === 2 ? 'Serving the tower and the factory.' : 'Helping residents around the district.'],
    worker: ['Worker robot', r.carrying ? 'Delivering goods to the shops.' : 'Returning to the factory for more goods.'],
    enforcer: ['Enforcement robot', sim.ownership === 2 ? 'Watching the streets for Hale Robotics.' : 'Guiding traffic and watching for accidents.'],
  }[r.kind];
  return { name: about[0]!, now: about[1]!, rows: [['Owned by', owner]] as [string, string][] };
}
