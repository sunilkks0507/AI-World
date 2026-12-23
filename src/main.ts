import './style.css';
import { DECISIONS, type OptionIndex } from './sim/decisions.ts';
import { POPULATION, STEPS_PER_YEAR, Sim, replay, type CharacterId } from './sim/sim.ts';
import { Stage, type Picked } from './view/stage.ts';
import { UI, OUTCOME, type FinishedRun, type Speed } from './ui/ui.ts';
import { speak } from './characters/speak.ts';

const SEED = 7;
const SECONDS_PER_YEAR = 30;
const CAST: CharacterId[] = ['asha', 'victor'];

let sim = new Sim(SEED);
let speed: Speed = 1;
let playing = false;
let carry = 0;
let selected: Picked | null = null;
let asked = false;
let ended = false;
/** The choices from the last finished run, shown as a hint when going back. */
let lastChoices: OptionIndex[] = [];
const runs: FinishedRun[] = [];

const canvas = document.querySelector<HTMLCanvasElement>('#city')!;
const ui = new UI({
  start() { playing = true; ui.begin(); },
  choose(option) {
    sim.choose(option);
    asked = false;
    ui.closeSheet();
    const now = sim;
    for (const id of CAST) {
      void speak(id, 'after', now).then((line) => {
        if (sim !== now) return;
        ui.say(id, line.text);
        if (line.action) sim.setAction(id, line.action);
      });
    }
  },
  speed(s) { speed = s; },
  rewind(decision) { restartWith(sim.choices.slice(0, decision)); },
  follow() {
    stage.follow = stage.follow ? null : selected;
    if (stage.follow) stage.touched = true;
  },
  closeCard() { selected = null; stage.follow = null; ui.card(null); },
  home() { selected = null; ui.card(null); stage.home(); },
});

function restartWith(choices: OptionIndex[]) {
  sim = replay(SEED, choices);
  while (!sim.pending) sim.step();
  stage.actors.dress(sim.people);
  carry = 0;
  asked = ended = false;
  selected = null;
  stage.follow = null;
  ui.hush();
  ui.closeSheet();
}

const calm = matchMedia('(prefers-reduced-motion: reduce)');
let stage: Stage;
try {
  stage = new Stage(canvas, POPULATION);
} catch {
  document.body.textContent = 'This city needs 3D graphics (WebGL), which this browser has turned off or doesn’t support. Try another browser or device.';
  throw new Error('WebGL is not available');
}
stage.actors.dress(sim.people);
ui.intro();

let down = { x: 0, y: 0 };
canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
canvas.addEventListener('pointerup', (e) => {
  if (!playing || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
  selected = stage.pick(sim, e.clientX, e.clientY, carry);
  if (!selected) stage.follow = null;
  else if (stage.follow) stage.follow = selected;
});

function screenText(): [string[], string, string] {
  if (sim.ownership === null) return [['Welcome, robots', 'Meridian, year 0'], '#ffffff', '#1c6d8c'];
  if (sim.support === 2) return sim.ownership === 2 ? [['Obey. Consume.', 'Hale Robotics'], '#ffffff', '#8f1d14'] : [['Work is your duty', 'No support available'], '#ffffff', '#3b3e42'];
  if (sim.support === 0) return [['Nobody left behind', 'Basic income paid today'], '#16202a', '#ffd166'];
  return [[['Your robot dividend', 'Paid to everyone'], ['Robots for hire', 'Compare local prices'], ['Hale Robotics', 'We own tomorrow']][sim.ownership]!, '#ffffff', ['#14786a', '#c2491d', '#23262c'][sim.ownership]!];
}

let last = performance.now();
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;

  if (playing && !sim.pending) {
    carry += dt * speed * (STEPS_PER_YEAR / SECONDS_PER_YEAR);
    while (carry >= 1) { sim.step(); carry -= 1; }
  }
  if (sim.pending && !asked) {
    asked = true;
    const at = sim;
    const setVoice = ui.decision(sim.pending, lastChoices[sim.choices.length] ?? null);
    for (const id of CAST) void speak(id, 'before', at).then((line) => { if (sim === at) setVoice(id, line.text); });
  }
  if (sim.done && !ended) {
    ended = true;
    lastChoices = [...sim.choices];
    const outcome = OUTCOME[sim.direction].short;
    const same = runs.findIndex((r) => r.choices.join() === sim.choices.join());
    if (same >= 0) runs.splice(same, 1);
    runs.unshift({ choices: [...sim.choices], scores: sim.scores, outcome });
    ui.end(sim, runs);
  }

  stage.city.setScreen(...screenText());
  const pace = !playing ? 0.6 : sim.pending ? 0 : speed;
  stage.render(sim, dt, dt * pace, carry, calm.matches);
  ui.update(sim, speed);
  for (const [i, id] of CAST.entries()) ui.placeTag(id, playing ? stage.project(sim, { type: 'person', id: i }, carry, 3.1) : null);
  if (selected) {
    const { type, id } = selected;
    const person = type === 'person' ? sim.people[id] : undefined;
    const robot = type === 'robot' ? sim.robots.find((r) => r.id === id) : undefined;
    if (person && !person.gone) ui.card({ person, sim }, Boolean(stage.follow));
    else if (robot) ui.card({ robot, sim }, Boolean(stage.follow));
    else { selected = null; ui.card(null); }
  } else ui.card(null);
}
requestAnimationFrame(frame);

// Lets the browser test jump through time without waiting.
if (import.meta.env.DEV) {
  Object.assign(window, {
    __city: {
      get sim() { return sim; },
      stage,
      skip(years: number) { for (let i = 0; i < years * STEPS_PER_YEAR && !sim.pending && !sim.done; i++) sim.step(); },
      decisions: DECISIONS.length,
    },
  });
}
