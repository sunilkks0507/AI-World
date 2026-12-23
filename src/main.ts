import './style.css';
import { DECISIONS, type Choice, type DecisionId, type OptionIndex } from './sim/decisions.ts';
import { BODIES, CAST, type CharacterId } from './sim/cast.ts';
import { POPULATION, STEPS_PER_YEAR, Sim, replay } from './sim/sim.ts';
import { FOCUS, Stage, type Picked } from './view/stage.ts';
import { hopeOf } from './view/look.ts';
import { UI, OUTCOME, type FinishedRun, type Speed } from './ui/ui.ts';
import { tourStops, type Stop } from './ui/tour.ts';
import { Sound } from './ui/sound.ts';
import { reactions, screenFor, writtenBefore } from './characters/script.ts';
import { speak } from './characters/speak.ts';

const SEED = 7;
const SECONDS_PER_YEAR = 60;
const STOP_SECONDS = 9;

let sim = new Sim(SEED);
let speed: Speed = 1;
let playing = false;
let carry = 0;
let selected: Picked | null = null;
let asked = false;
let ended = false;
/** The choices from the last finished run, shown as a hint when going back. */
let lastPicks = new Map<DecisionId, OptionIndex>();
/** When to glide back to the middle of the city after showing a change. */
let returnAt = Infinity;
let tour: { stops: Stop[]; at: number; until: number } | null = null;
const sound = new Sound();
const runs: FinishedRun[] = [];

const canvas = document.querySelector<HTMLCanvasElement>('#city')!;
const ui = new UI({
  start() { playing = true; ui.begin(); },
  choose(option) {
    const decision = sim.pending;
    if (!decision) return;
    sim.choose(option);
    asked = false;
    ui.closeSheet();
    const wasTouched = stage.touched;
    if (!stage.follow) {
      stage.lookAt(FOCUS[decision.id]);
      returnAt = wasTouched ? Infinity : performance.now() + 11_000;
    }
    const now = sim;
    for (const { id, line } of reactions(decision.id, option)) {
      void speak(id, 'after', now, line).then((said) => {
        if (sim !== now) return;
        ui.say(id, said.text);
        if (said.action) sim.setAction(id, said.action);
      });
    }
  },
  speed(s) { speed = s; },
  rewind(index) { restartWith(sim.choices.slice(0, index)); },
  meet(id) {
    selected = id === 'civic' ? { type: 'civic', id: 0 } : { type: 'person', id: BODIES.indexOf(id) };
    returnAt = Infinity;
    if (id === 'civic') stage.lookAt(FOCUS.control);
    else stage.follow = selected;
    stage.touched = true;
  },
  sound() { return sound.toggle(); },
  nextStop() { showStop((tour?.at ?? 0) + 1); },
  skipTour() { showStop(Infinity); },
  follow() {
    stage.follow = stage.follow ? null : selected;
    if (stage.follow) stage.touched = true;
  },
  closeCard() { selected = null; stage.follow = null; ui.card(null); },
  home() { selected = null; returnAt = Infinity; ui.card(null); stage.wholeCity(); },
});

/** Move the closing tour to a stop, or finish it and show the ending. */
function showStop(at: number) {
  if (!tour) return;
  const stop = tour.stops[at];
  if (stop) {
    tour.at = at;
    tour.until = performance.now() + STOP_SECONDS * 1000;
    stage.lookAt(stop.spot);
    ui.tour(stop, at, tour.stops.length);
    return;
  }
  tour = null;
  ui.hideTour();
  stage.home();
  const made: Choice[] = [...sim.ledger.made];
  lastPicks = new Map(made.map((c) => [c.decision.id, c.option]));
  const key = (list: readonly Choice[]) => list.map((c) => c.decision.id + c.option).join();
  const same = runs.findIndex((r) => key(r.made) === key(made));
  if (same >= 0) runs.splice(same, 1);
  runs.unshift({ made, scores: sim.scores, outcome: OUTCOME[sim.direction].short });
  ui.end(sim, runs);
}

function restartWith(choices: OptionIndex[]) {
  sim = replay(SEED, choices);
  while (!sim.pending) sim.step();
  stage.actors.dress(sim.people);
  carry = 0;
  asked = ended = false;
  selected = null;
  tour = null;
  returnAt = Infinity;
  stage.home();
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
  if (stage.follow || selected) returnAt = Infinity;
  if (!selected) stage.follow = null;
  else if (stage.follow) stage.follow = selected;
});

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
    ui.hush();
    const setVoice = ui.decision(sim.pending, lastPicks.get(sim.pending.id) ?? null);
    const { id: about } = sim.pending;
    for (const id of CAST) void speak(id, 'before', at, writtenBefore(id, about)).then((line) => { if (sim === at) setVoice(id, line.text); });
  }
  if (sim.done && !ended) {
    ended = true;
    ui.hush();
    tour = { stops: tourStops(sim), at: 0, until: 0 };
    showStop(0);
  }

  if (tour && now > tour.until) showStop(tour.at + 1);
  if (now > returnAt) {
    returnAt = Infinity;
    if (!stage.touched && !stage.follow) stage.home();
  }

  const [title, sub, ink, ground] = screenFor(sim);
  stage.city.setScreen([title, sub], ink, ground);
  sound.update(hopeOf(sim.scores), sim.scores[3]);
  const pace = !playing ? 0.6 : sim.pending ? 0 : speed;
  stage.render(sim, dt, dt * pace, carry, calm.matches);
  ui.update(sim, speed);
  const where = {} as Record<CharacterId, { x: number; y: number } | null>;
  for (const id of CAST) {
    const who: Picked = id === 'civic' ? { type: 'civic', id: 0 } : { type: 'person', id: BODIES.indexOf(id) };
    where[id] = playing ? stage.project(sim, who, carry, 3.4) : null;
  }
  ui.placeTags(where);
  if (selected) {
    const { type, id } = selected;
    const person = type === 'person' ? sim.people[id] : undefined;
    const robot = type === 'robot' ? sim.robots.find((r) => r.id === id) : undefined;
    if (person && !person.gone) ui.card({ person, sim }, Boolean(stage.follow));
    else if (robot) ui.card({ robot, sim }, Boolean(stage.follow));
    else if (type === 'civic') ui.card({ civic: true, sim });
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
